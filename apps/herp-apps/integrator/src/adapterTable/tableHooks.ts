import type Adapter from "../adapter/Adapter.js";
import type { HerpContent, HerpValues, IHerpClient } from "../sync/HerpClient.js";
import type { IReportSink } from "../sync/RunReport.js";
import Fs from "node:fs";
import { createRequire } from "node:module";
import { clusterKeyForLabel } from "../cluster/clusterEngine.js";

/**
 * @file Table hooks for sync tables. A sync table yml may declare a hooks
 * module via the top-level `hooks` key (a filename inside `configuration/`,
 * e.g. `articleImport.cjs`). The module is DOMAIN configuration — unversioned like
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
 *    `skip: true` drops the row entirely (counted as `hookSkips`). With
 *    `keep: true` as well, a `deleteMissing` table keeps the row's record.
 *  - `finishRun(state, error?)` (optional) runs once per BULK run after the
 *    row loop, on success and on failure alike (`error` carries the run's
 *    error message on the failure path; `state` is undefined when prepareRun
 *    itself threw). Never for CDC-driven single-item syncs. A throwing
 *    finishRun is logged and never fails the run. The hook flushes pending
 *    batches / posts the run end here.
 *
 * Dry runs and probes (`skipHashShortcut`) execute all hooks (they must not
 * write on their own — everything they touch goes through the returned
 * values); the engine gates all writes. After such a run the engine drops the
 * prepared state, so a later single-item sync prepares again with real
 * parameters instead of reusing a probe state.
 * Loading mirrors `loadClusterRules`: a missing file means the table runs
 * without hooks (warned), an existing-but-invalid module throws a boot
 * validation error naming the file.
 */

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
    /**
     * With `skip: true` only: the row is dropped, but its herp record stays. For a table with
     * `sync.toHerp.deleteMissing` the row's key counts as kept, so its record is not deleted. Use it
     * for a transient miss (a referenced record is not in herp yet). A plain `skip: true` counts as
     * missing: the row has moved elsewhere and its record is deleted.
     */
    keep?: boolean;
}

export interface ITableHooksModule {
    prepareRun?(ctx: ITableHookPrepareContext): Promise<unknown>;
    deriveValues?(input: ITableHookDeriveInput): Promise<ITableHookDeriveResult | undefined>;
    /** Once per bulk run after the row loop; `error` is set on the failure path. */
    finishRun?(state: unknown, error?: string): Promise<void>;
}

function fail(file: string, problem: string): never {
    throw new Error(
        `Invalid table hooks in ${file}: ${problem}. ` +
            "The file must export { prepareRun?(ctx), deriveValues?(input), finishRun?(state, error?) } " +
            "with at least one of prepareRun / deriveValues.",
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
    for (const name of ["prepareRun", "deriveValues", "finishRun"] as const) {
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
