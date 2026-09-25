/**
 * Table hooks (plan C3): a sync table yml may declare a hooks module via the
 * top-level `hooks` key (a filename inside `configuration/`, e.g.
 * `articleImport.cjs`). The module is DOMAIN configuration — unversioned like
 * `configuration/sync.cjs` / `configuration/cluster.cjs` — and supplies
 * per-run/per-row derivation logic the declarative yml mapping cannot express
 * (usage-window lookups, conditional assignments, free-text parsers, ...).
 *
 * Contract (deliberately minimal):
 *  - `prepareRun(ctx)` runs once per sync run (and lazily before the first
 *    CDC-driven single-item sync when no bulk run prepared it yet). Whatever
 *    it returns is handed to every `deriveValues` call as `state`.
 *  - `deriveValues(input)` runs per source row AFTER the yml mapping. Returned
 *    `values` are merged over the mapped values (top-level keys, hook wins);
 *    `skip: true` drops the row entirely (counted as `hookSkips`).
 *
 * Dry runs execute both hooks (they must not write on their own — everything
 * they touch goes through the returned values); the engine gates all writes.
 * Loading mirrors `loadClusterRules`: a missing file means the table runs
 * without hooks (warned), an existing-but-invalid module throws a boot
 * validation error naming the file.
 */
import type Adapter from "../adapter/Adapter.js";
import type { HerpContent, HerpValues, IHerpClient } from "../sync/HerpClient.js";
import type { IReportSink } from "../sync/RunReport.js";
import Fs from "node:fs";
import { createRequire } from "node:module";
import { clusterKeyForLabel } from "../cluster/clusterEngine.js";

/**
 * Generic engine mechanics exposed to hooks modules, so domain code can reuse
 * engine algorithms instead of duplicating them. `clusterKeyForLabel` computes
 * the cluster key of one label with the SAME mechanics the cluster dry-run
 * task uses — the hooks module supplies the (domain) rules, typically by
 * requiring its sibling `configuration/cluster.cjs`.
 */
export interface ITableHookEngine {
    clusterKeyForLabel: typeof clusterKeyForLabel;
}

export const tableHookEngine: ITableHookEngine = { clusterKeyForLabel };

export interface ITableHookPrepareContext {
    /** Source adapter of the table — read-only queries via `lookup` etc. */
    adapter: Adapter;
    /** herp client for run-start resolutions (legacy records, code maps, ...). */
    herp: IHerpClient;
    /** Report sink pre-scoped to the table (rowId "prepareRun"); absent on CDC-driven lazy preparation. */
    report?: IReportSink;
    /**
     * Run parameters. Task payloads are parameterless today, so this is `{}`
     * unless a caller passes `SyncRunOptions.hookParams`; defaults therefore
     * live in the hooks module itself (e.g. a cutoff window).
     */
    params: Record<string, unknown>;
    /** Generic engine mechanics (see {@link ITableHookEngine}). */
    engine: ITableHookEngine;
}

export interface ITableHookDeriveInput {
    /** The raw source row, as fetched by the adapter. */
    row: Record<string, unknown>;
    /** The values the yml mapping produced for this row. */
    mapped: HerpValues;
    /** The raw herp document matched via the sync key, when one exists. */
    existing?: HerpContent;
    /** Whatever `prepareRun` returned (undefined when no prepareRun). */
    state: unknown;
    /** Report sink pre-scoped to the table/row. */
    report?: IReportSink;
}

export interface ITableHookDeriveResult {
    /** Merged over the mapped values (top-level keys) — the hook wins. */
    values?: HerpValues;
    /** True: drop this row entirely (no write, counted as hookSkips). */
    skip?: boolean;
}

export interface ITableHooksModule {
    prepareRun?(ctx: ITableHookPrepareContext): Promise<unknown>;
    deriveValues?(input: ITableHookDeriveInput): Promise<ITableHookDeriveResult | undefined>;
}

function fail(file: string, problem: string): never {
    throw new Error(
        `Invalid table hooks in ${file}: ${problem}. ` +
            "The file must export { prepareRun?(ctx), deriveValues?(input) } " +
            "with at least one of the two functions.",
    );
}

/**
 * Shape validation of a loaded hooks module. Throws a helpful error naming
 * the file. Exported for tests; {@link loadTableHooks} applies it.
 */
export function validateTableHooks(value: unknown, file: string): ITableHooksModule {
    if (typeof value !== "object" || value === null) {
        fail(file, "module.exports must be an object");
    }
    const mod = value as Record<string, unknown>;
    for (const name of ["prepareRun", "deriveValues"] as const) {
        if (mod[name] !== undefined && typeof mod[name] !== "function") {
            fail(file, `"${name}" must be a function when present`);
        }
    }
    if (mod.prepareRun === undefined && mod.deriveValues === undefined) {
        fail(file, "at least one of prepareRun / deriveValues must be exported");
    }
    return value as ITableHooksModule;
}

const requireCjs = createRequire(import.meta.url);

/**
 * Load a hooks module (CommonJS, like `configuration/cluster.cjs`).
 * Returns `undefined` when the file does not exist — the table then runs
 * without hooks (the caller warns). Throws (naming the file) when the module
 * exists but does not load cleanly or fails the shape validation.
 */
export function loadTableHooks(filePath: string): ITableHooksModule | undefined {
    if (!Fs.existsSync(filePath)) return undefined;
    let mod: unknown;
    try {
        mod = requireCjs(filePath);
    } catch (e) {
        throw new Error(`Failed to load table hooks from ${filePath}: ${(e as Error).message}`);
    }
    return validateTableHooks(mod, filePath);
}
