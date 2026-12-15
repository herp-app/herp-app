import type { IConfiguration } from "../index.js";
import type { IService, ISyncTable } from "../interfaces/interfaces.js";
import type { IHerpClient } from "./HerpClient.js";
import type AdapterTable from "../adapterTable/AdapterTable.js";
import type { ISyncTableStatus } from "../adapterTable/AdapterTable.js";
import type { Options } from "sequelize";
import Fs from "fs";
import Path from "path";
import yaml from "js-yaml";
import { fileURLToPath } from "node:url";
import Adapter from "../adapter/Adapter.js";
import adapterFactory from "../adapter/adapterFactory.js";
import adapterTableFactory from "../adapterTable/adapterTableFactory.js";
import ChangeRuns from "../adapterTable/changeRuns.js";
import { describeError } from "../adapterTable/AdapterTable.js";
import DeadLetterStore, { type IDeadLetter } from "./DeadLetters.js";
import { loadTableHooks } from "../adapterTable/tableHooks.js";
import HashTable from "./HashTable.js";
import RunReport from "./RunReport.js";
import { retryWithBackoff, type RetryOptions } from "../utils/utils.js";
import { ValueFunctions } from "../transformers/valueFnc.js";
import { validateSyncTable } from "../validation/validateSyncTable.js";

/**
 * @file The sync orchestrator: loads the yml tables, owns the adapters and the hash table, runs
 * syncAll (optionally without starting workflows in herp, for the night sync), single tables and
 * the herp pushes, and reports progress and run reports. It wires the aggregate tables that follow
 * a row table (`followParent`) to that table.
 */

export type { ISyncTableStatus } from "../adapterTable/AdapterTable.js";
export type { IDeadLetter } from "./DeadLetters.js";
export type { IReportEntry, IReportSink } from "./RunReport.js";

/** Options accepted by the bulk sync entry points. */
export interface SyncAllOptions {
    /**
     * Dry run: full mapping, validation and report collection, but no herp
     * writes, no table writes, no hash-table updates. The returned statuses
     * carry the would-be creates / updates / skips / conflicts counts.
     */
    dryRun?: boolean;
    /**
     * Parameters for table-hooks `prepareRun` (see adapterTable/tableHooks.ts).
     * Nothing populates this yet — task payloads are parameterless — so hook
     * defaults apply; a future task-parameter protocol threads through here.
     */
    hookParams?: Record<string, unknown>;
    /**
     * Bypass the hash short-circuit so every source row runs through mapping
     * and hooks (probe runs). See AdapterTable SyncRunOptions.
     */
    skipHashShortcut?: boolean;
    /**
     * Start no workflow in herp for the writes of the run (the night sync, whose derived values are
     * rebuilt afterwards). See AdapterTable SyncRunOptions.
     */
    skipWorkflowTriggering?: boolean;
}

export interface SyncOptions {
    configurationPath?: string;
    /** Test-only: override the herp client (real entry-point wraps a service connector). */
    herp: IHerpClient;
    /** Test-only: override the value-function registry. */
    valueFns?: ValueFunctions;
    /** Retry behaviour for herp→table pushes before they are dead-lettered. */
    retry?: RetryOptions;
}

/**
 * Top-level orchestrator. Owns the adapter instances, the SyncTables and
 * the persistent hashtable. The previous polling-based `syncAll` is gone:
 * every batch sync resolves a real promise when it finishes.
 */
export default class Sync {
    private _adapters: Map<string, Adapter> = new Map();
    private _tables: AdapterTable[] = [];
    private _hashTable: HashTable;
    private _deadLetters: DeadLetterStore;
    private _herp: IHerpClient;
    private _valueFns: ValueFunctions;
    private _config: IConfiguration;
    private _configPath?: string;
    private _retry: RetryOptions;
    private _activeSync?: Promise<ISyncTableStatus[]>;
    /** One record at a time across all tables: change events of a view and its base table write the same record. */
    private readonly _changeRuns = new ChangeRuns();

    constructor(config: IConfiguration, opts: SyncOptions) {
        this._config = config;
        this._herp = opts.herp;
        this._configPath = opts.configurationPath;
        this._valueFns = opts.valueFns ?? ValueFunctions.fromDefaults();
        this._retry = opts.retry ?? {};
        // Without a hashTable block the digests live in a sqlite file next to the ymls — the
        // shape every deployment used so far; a config.json that only carries the connection
        // the core wrote at install must not crash the app on a Sequelize dialect error.
        let hashTable = config?.hashTable;
        if (!hashTable || Object.keys(hashTable).length === 0) {
            const storage = Path.join(Path.dirname(opts.configurationPath ?? "configuration/config.json"), "hashes.sqlite");
            console.warn(`Sync: no hashTable in the configuration — using sqlite ${storage}`);
            hashTable = { dialect: "sqlite", storage };
        }
        this._hashTable = new HashTable(hashTable as unknown as Options);
        // Dead letters ride on the hash table's connection — no extra DB config.
        this._deadLetters = new DeadLetterStore(this._hashTable.connection);
    }

    public get tables(): AdapterTable[] {
        return [...this._tables];
    }

    public adapter(name: string): Adapter | undefined {
        return this._adapters.get(name);
    }

    public async init(): Promise<void> {
        await this._hashTable.init();
        await this._deadLetters.init();

        // A source DB that is down at boot must not take the other services
        // with it — the app keeps booting, but the failure is surfaced on
        // every table of the broken service (task status shows WHY nothing
        // syncs) and its change feed stays unsubscribed instead of polling a
        // dead source into console spam.
        const installFailures = new Map<string, string>();
        for (const svc of this._config.services) {
            const adapter = adapterFactory(svc as IService);
            try {
                await adapter.install();
            } catch (e) {
                const error = describeError(e);
                console.error(`Sync: install of adapter "${adapter.name}" failed:`, error);
                installFailures.set(adapter.name, error);
            }
            this._adapters.set(adapter.name, adapter);
        }

        if (!Array.isArray(this._config?.services) || this._config.services.length === 0) {
            console.error("Sync: no services in the configuration (app.app.services) — nothing to sync; tables load but every source is missing");
        }
        const definitions = await this._loadDefinitions();
        const adapters = Array.from(this._adapters.values());
        for (const def of definitions) {
            try {
                // Declared hooks module (domain configuration, next to the
                // ymls). A missing file only warns — the table then runs
                // without hooks; a broken module is a boot validation error
                // (thrown by loadTableHooks, naming the file) and the table
                // is not registered.
                let hooks;
                if (def.hooks) {
                    const hooksPath = Path.join(this._configDir(), def.hooks);
                    hooks = loadTableHooks(hooksPath);
                    if (!hooks) {
                        console.warn(
                            `SyncTable "${def.name}": declared hooks module ${hooksPath} does not exist — table runs without hooks`,
                        );
                    }
                }
                const t = adapterTableFactory(def, adapters, this._herp, this._hashTable, this._valueFns, { hooks, changeRuns: this._changeRuns });
                this._tables.push(t);
            } catch (e) {
                console.error(`SyncTable "${def.name}" init failed:`, (e as Error).message);
            }
        }
        this._tables.sort((a, b) => a.syncOrder - b.syncOrder);
        this._wireFollowers();

        for (const t of this._tables) {
            const failure = installFailures.get(t.definition.serviceName);
            if (failure) t.markAdapterInstallFailed(failure);
        }

        await Promise.all(this._tables.map((t) => t.init()));
        // Adapters whose install failed are not started either — their change
        // detection would only produce a permanent error loop.
        await Promise.all(adapters.filter((a) => !installFailures.has(a.name)).map((a) => a.init()));
    }

    /**
     * Hands every aggregate table with `followParent` to the row table it names, in syncOrder.
     * Only a row table with toHerp can be followed. A name that misses is a configuration error,
     * reported like the yml errors at boot: the table still runs, it only does not follow.
     */
    private _wireFollowers(): void {
        for (const table of this._tables) {
            const parentName = table.definition.sync.toHerp?.aggregate?.followParent;
            if (parentName === undefined) continue;
            const parent = this._tables.find((candidate) => candidate.name === parentName);
            if (!parent) {
                console.error(`SyncTable "${table.name}": followParent "${parentName}" names no table — it does not follow`);
                continue;
            }
            const parentToHerp = parent.definition.sync.toHerp;
            if (!parentToHerp || parentToHerp.aggregate) {
                console.error(
                    `SyncTable "${table.name}": followParent "${parentName}" names ${parentToHerp ? "an aggregate table" : "a table without toHerp"} — only a row table that syncs to herp can be followed`,
                );
                continue;
            }
            parent.addFollower(table);
        }
    }

    public async dispose(): Promise<void> {
        await Promise.all(this._tables.map((t) => t.dispose()));
        await Promise.all(Array.from(this._adapters.values()).map((a) => a.dispose()));
        await this._hashTable.close();
    }

    /** The directory yml configs live in — run reports go to `<dir>/reports`. */
    private _configDir(): string {
        const __filename = fileURLToPath(import.meta.url);
        const __dirname = Path.dirname(__filename);
        return this._configPath
            ? Path.dirname(this._configPath)
            : Path.join(__dirname, "..", "..", "configuration");
    }

    private async _loadDefinitions(): Promise<ISyncTable[]> {
        const dir = this._configDir();
        let files: string[];
        try {
            files = (await Fs.promises.readdir(dir, { withFileTypes: true }))
                .filter((d) => d.isFile() && /\.(ya?ml)$/i.test(d.name))
                .map((d) => d.name);
        } catch (e) {
            console.warn(`Sync: could not read config dir ${dir}:`, (e as Error).message);
            return [];
        }
        const out: ISyncTable[] = [];
        for (const file of files) {
            try {
                const raw = yaml.load(Fs.readFileSync(Path.join(dir, file), "utf8"));
                const definition = validateSyncTable(raw, file);
                if (definition.enabled === false) {
                    console.log(`Sync: table "${definition.name}" (${file}) is disabled — skipped`);
                    continue;
                }
                out.push(definition);
            } catch (e) {
                console.error(`Sync: failed to load ${file}:`, (e as Error).message);
            }
        }
        return out;
    }

    /**
     * Whether a syncAll is currently in flight.
     * Callers (e.g. the hERP task UI) use this to know if the task is busy —
     * it is more reliable than scanning per-table statuses, which can leave
     * misleading "idle" entries when a table has no toHerp block.
     */
    public get isRunning(): boolean {
        return this._activeSync !== undefined;
    }

    /**
     * Run every sync sequentially. Idempotent: a concurrent call returns the
     * promise of the in-flight run instead of starting a second one.
     */
    public syncAll(opts: SyncAllOptions = {}): Promise<ISyncTableStatus[]> {
        if (this._activeSync) return this._activeSync;
        // Reset every participating table up-front so the aggregate progress
        // bar starts at 0% — without this, tables that haven't been reached
        // yet are still "done" (from boot or the previous run) and overstate
        // the overall percentage.
        for (const t of this._tables) {
            if (t.participatesInSyncAll) t.resetForBulkSync();
        }
        this._activeSync = this._runSyncAll(opts).finally(() => {
            this._activeSync = undefined;
        });
        return this._activeSync;
    }

    private async _runSyncAll(opts: SyncAllOptions): Promise<ISyncTableStatus[]> {
        await this._runTables(this._tables, opts);
        return this._tables.map((t) => t.status());
    }

    /**
     * Shared run setup/teardown for every bulk entry point (syncAll and
     * syncByTable): one RunReport per run, sequential enqueue + start per
     * table, report CSVs written and attached to the table statuses at the
     * end. Per-run status fields are reset inside syncAllToHerpStart, so
     * every path through here starts from a clean status.
     */
    private async _runTables(tables: AdapterTable[], opts: SyncAllOptions): Promise<void> {
        const report = new RunReport();
        for (const t of tables) {
            try {
                await t.syncAllToHerpEnqueue();
                await t.syncAllToHerpStart({
                    dryRun: opts.dryRun,
                    report,
                    hookParams: opts.hookParams,
                    skipHashShortcut: opts.skipHashShortcut,
                    skipWorkflowTriggering: opts.skipWorkflowTriggering,
                });
            } catch (e) {
                console.error(`sync: ${t.name} crashed:`, (e as Error).message);
            }
        }
        await this._writeRunReport(report);
    }

    /**
     * Write the per-table run-report CSVs to `<configDir>/reports` and attach
     * path + row count to each table's status. A run without report rows
     * writes nothing.
     */
    private async _writeRunReport(report: RunReport): Promise<void> {
        try {
            const written = await report.write(Path.join(this._configDir(), "reports"));
            for (const file of written) {
                this._tables.find((t) => t.name === file.table)?.setReportInfo(file.path, file.rows);
                const dropped =
                    file.droppedRows > 0 ? `, ${file.droppedRows} rows dropped by the cap` : "";
                console.log(`[sync] run report: ${file.path} (${file.rows} rows${dropped})`);
            }
        } catch (e) {
            console.warn(`Sync: failed to write run report:`, describeError(e));
        }
    }

    /**
     * Overall progress across every table that participates in `syncAll`,
     * as a simple unweighted average. With 5 tables and the first at 75 %,
     * the overall is 15 %. fromHerp-only tables are excluded.
     */
    public overallPercentage(): number {
        const participating = this._tables.filter((t) => t.participatesInSyncAll);
        if (participating.length === 0) return 100;
        const sum = participating.reduce((acc, t) => acc + t.status().donePercentage, 0);
        return Math.round((sum / participating.length) * 100) / 100;
    }

    public async syncByTable(
        name: string,
        opts: SyncAllOptions = {},
    ): Promise<ISyncTableStatus | undefined> {
        const table = this._tables.find((t) => t.name === name);
        if (!table) throw new Error(`Table ${name} does not exist`);
        // A down source DB surfaces as an "error" status on the table (see
        // AdapterTable._countSource) — never as a raw driver rejection here.
        await this._runTables([table], opts);
        return table.status();
    }

    public async status(): Promise<ISyncTableStatus[]> {
        return this._tables.map((t) => t.status());
    }

    public async statusByTable(name: string): Promise<ISyncTableStatus | undefined> {
        return this._tables.find((t) => t.name === name)?.status();
    }

    public async clearCache(): Promise<void> {
        await this._hashTable.clear();
    }

    /**
     * Push a single herp document into its mapped source-system row.
     * Use this from herp-side change subscriptions (websocket, webhook, …).
     *
     * Each push is retried with backoff; whatever still fails afterwards is
     * persisted as a dead letter instead of being lost, and can be inspected
     * via {@link deadLetters} and re-run via {@link requeueDeadLetter}.
     */
    public async pushFromHerp(entity: string, values: Record<string, unknown>): Promise<void> {
        const targets = this._tables.filter(
            (t) => t.entity === entity && t.definition.sync.fromHerp,
        );
        for (const t of targets) {
            try {
                await retryWithBackoff(() => t.syncItemToTable(values), this._retry);
            } catch (e) {
                const key = t.herpKeyOf(values) ?? "";
                const error = describeError(e);
                console.error(
                    `pushFromHerp: ${t.name}/${key} failed after retries — dead-lettered:`,
                    error,
                );
                await this._deadLetters.add({
                    syncName: t.name,
                    direction: "toTable",
                    key,
                    payload: values,
                    error,
                    attempts: Math.max(1, this._retry.attempts ?? 3),
                });
            }
        }
    }

    /** All currently parked dead letters, oldest first. */
    public async deadLetters(): Promise<IDeadLetter[]> {
        return this._deadLetters.list();
    }

    /**
     * Re-run one dead-lettered push. The entry is removed only after the
     * replay actually took effect (a write, or the table already holding the
     * state); every silent no-op path — unparseable payload, conflict skip,
     * missing key — keeps the letter parked and throws so the caller sees why.
     */
    public async requeueDeadLetter(id: number): Promise<void> {
        const entry = await this._deadLetters.get(id);
        if (!entry) throw new Error(`Dead letter ${id} does not exist`);
        const table = this._tables.find((t) => t.name === entry.syncName);
        if (!table) throw new Error(`Dead letter ${id} references unknown table "${entry.syncName}"`);

        if (entry.direction === "toTable") {
            if (entry.payloadError) {
                throw new Error(
                    `Dead letter ${id}: stored payload is not a valid JSON object (${entry.payloadError}) — refusing to replay an empty payload`,
                );
            }
            const outcome = await table.syncItemToTable(entry.payload);
            if (outcome !== "written" && outcome !== "unchanged") {
                throw new Error(`Dead letter ${id}: requeue did not write (outcome: ${outcome})`);
            }
        } else {
            await table.syncItemToHerp(entry.key);
        }
        await this._deadLetters.remove(id);
    }
}
