import type { IConfiguration } from "../index.js";
import type { IService, ISyncTable } from "../interfaces/interfaces.js";
import type { IHerpClient } from "./HerpClient.js";
import type AdapterTable from "../adapterTable/AdapterTable.js";
import type { ISyncTableStatus } from "../adapterTable/AdapterTable.js";
import Fs from "fs";
import Path from "path";
import yaml from "js-yaml";
import { fileURLToPath } from "node:url";
import Adapter from "../adapter/Adapter.js";
import adapterFactory from "../adapter/adapterFactory.js";
import adapterTableFactory from "../adapterTable/adapterTableFactory.js";
import HashTable from "./HashTable.js";
import { ValueFunctions } from "../transformers/valueFnc.js";
import { validateSyncTable } from "../validation/validateSyncTable.js";

export type { ISyncTableStatus } from "../adapterTable/AdapterTable.js";

export interface SyncOptions {
    configurationPath?: string;
    /** Test-only: override the herp client (real entry-point wraps a service connector). */
    herp: IHerpClient;
    /** Test-only: override the value-function registry. */
    valueFns?: ValueFunctions;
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
    private _herp: IHerpClient;
    private _valueFns: ValueFunctions;
    private _config: IConfiguration;
    private _configPath?: string;
    private _activeSync?: Promise<ISyncTableStatus[]>;

    constructor(config: IConfiguration, opts: SyncOptions) {
        this._config = config;
        this._herp = opts.herp;
        this._configPath = opts.configurationPath;
        this._valueFns = opts.valueFns ?? ValueFunctions.fromDefaults();
        this._hashTable = new HashTable(config.hashTable as any);
    }

    public get tables(): AdapterTable[] {
        return [...this._tables];
    }

    public adapter(name: string): Adapter | undefined {
        return this._adapters.get(name);
    }

    public async init(): Promise<void> {
        await this._hashTable.init();

        for (const svc of this._config.services) {
            const adapter = adapterFactory(svc as IService);
            await adapter.install();
            this._adapters.set(adapter.name, adapter);
        }

        const definitions = await this._loadDefinitions();
        const adapters = Array.from(this._adapters.values());
        for (const def of definitions) {
            try {
                const t = adapterTableFactory(def, adapters, this._herp, this._hashTable, this._valueFns);
                this._tables.push(t);
            } catch (e) {
                console.error(`SyncTable "${def.name}" init failed:`, (e as Error).message);
            }
        }
        this._tables.sort((a, b) => a.syncOrder - b.syncOrder);

        await Promise.all(this._tables.map((t) => t.init()));
        await Promise.all(adapters.map((a) => a.init()));
    }

    public async dispose(): Promise<void> {
        await Promise.all(this._tables.map((t) => t.dispose()));
        await Promise.all(Array.from(this._adapters.values()).map((a) => a.dispose()));
        await this._hashTable.close();
    }

    private async _loadDefinitions(): Promise<ISyncTable[]> {
        const __filename = fileURLToPath(import.meta.url);
        const __dirname = Path.dirname(__filename);
        const dir = this._configPath
            ? Path.dirname(this._configPath)
            : Path.join(__dirname, "..", "..", "configuration");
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
                out.push(validateSyncTable(raw, file));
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
    public syncAll(): Promise<ISyncTableStatus[]> {
        if (this._activeSync) return this._activeSync;
        // Reset every participating table up-front so the aggregate progress
        // bar starts at 0% — without this, tables that haven't been reached
        // yet are still "done" (from boot or the previous run) and overstate
        // the overall percentage.
        for (const t of this._tables) {
            if (t.participatesInSyncAll) t.resetForBulkSync();
        }
        this._activeSync = this._runSyncAll().finally(() => {
            this._activeSync = undefined;
        });
        return this._activeSync;
    }

    private async _runSyncAll(): Promise<ISyncTableStatus[]> {
        const results: ISyncTableStatus[] = [];
        for (const t of this._tables) {
            try {
                await t.syncAllToHerpEnqueue();
                results.push(await t.syncAllToHerpStart());
            } catch (e) {
                console.error(`syncAll: ${t.name} crashed:`, (e as Error).message);
                results.push(t.status());
            }
        }
        return results;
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

    public async syncByTable(name: string): Promise<ISyncTableStatus | undefined> {
        const table = this._tables.find((t) => t.name === name);
        if (!table) throw new Error(`Table ${name} does not exist`);
        await table.syncAllToHerpEnqueue();
        return table.syncAllToHerpStart();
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
     */
    public async pushFromHerp(entity: string, values: Record<string, unknown>): Promise<void> {
        const targets = this._tables.filter(
            (t) => t.entity === entity && t.definition.sync.fromHerp,
        );
        for (const t of targets) await t.syncItemToTable(values);
    }
}
