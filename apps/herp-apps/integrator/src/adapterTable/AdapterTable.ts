import type { ModelStatic } from "sequelize";
import type {
    IMappingEntry,
    ISyncTable,
    ISyncTableAggregate,
    ISyncTableToHerp,
    Transformers,
} from "../interfaces/interfaces.js";
import type { HashModel } from "../sync/HashTable.js";
import type { HerpContent, IHerpClient, IHerpWriteOptions } from "../sync/HerpClient.js";
import { withoutWorkflowTriggering } from "../sync/HerpClient.js";
import type RunReport from "../sync/RunReport.js";
import type { IReportSink } from "../sync/RunReport.js";
import type { ValueFunctions } from "../transformers/valueFnc.js";
import type { ITableHooksModule } from "./tableHooks.js";
import _ from "lodash";
import Adapter from "../adapter/Adapter.js";
import HashTable from "../sync/HashTable.js";
import { tableHookEngine } from "./tableHooks.js";
import ChangeRuns from "./changeRuns.js";
import transform, { type TransformContext } from "../transformers/index.js";

/**
 * @file One sync table: reads rows from an adapter and writes them into herp (and back), with hash
 * baselines, conflict handling, skip filters and the child-table aggregation into a parent field.
 * A bulk run may write without starting workflows in herp (`skipWorkflowTriggering`, the night sync).
 * After a complete bulk run a table with `deleteMissing` deletes the herp records whose row is gone
 * (with a present query: whose row is gone from the whole source, not only from the run's window).
 * An `updateOnly` table only updates records another table made, and a live change that missed a
 * mandatory field is tried again after the delays of `retryLive`.
 * A single row that synced hands its key to the aggregate tables that follow it (`followParent`).
 * A side-data table (`keepAuditFields`) updates its records without changing their editor and save time.
 */

export interface ISyncTableStatus {
    name: string;
    numberOfElements: number;
    processedElements: number;
    donePercentage: number;
    status: "idle" | "busy" | "done" | "error";
    error?: string;
    syncStart?: Date;
    syncEnd?: Date;
    duration?: number;
    /** rows that hit a conflict during the last run */
    conflicts?: number;
    /** rows that were skipped because herp rejected them or a transformer threw */
    rowErrors?: number;
    /** first N row errors, kept for diagnostics in the task result UI */
    rowErrorSamples?: Array<{ id: string; reason: string; payload?: unknown }>;
    /** documents created during the last run (would-be creates on a dry run) */
    creates?: number;
    /** documents updated during the last run (would-be updates on a dry run) */
    updates?: number;
    /** unchanged rows skipped via the hash table during the last run */
    skips?: number;
    /** rows dropped by the hooks module (`deriveValues` returned skip: true) */
    hookSkips?: number;
    /** rows / groups left untouched because their herp record matched `sync.toHerp.skip.filter` */
    filterSkips?: number;
    /** rows of an `updateOnly` table skipped because their herp record does not exist (yet) */
    missingSkips?: number;
    /** herp records deleted by `sync.toHerp.deleteMissing` after the last run */
    deletes?: number;
    /** path of the run-report CSV, when the last run produced report rows */
    reportPath?: string;
    /** number of rows in the run-report CSV */
    reportRows?: number;
}

/** Per-invocation options accepted by every sync entry point. */
export interface SyncRunOptions {
    /**
     * Dry run: full mapping, validation and report collection, but no herp
     * writes, no table writes and no hash-table updates. The status counts
     * would-be creates / updates / skips / conflicts.
     */
    dryRun?: boolean;
    /** Run-report collector unresolved events are recorded into. */
    report?: RunReport;
    /**
     * Parameters handed to the hooks module's `prepareRun` (see
     * tableHooks.ts). Task payloads are parameterless today, so nothing in
     * the app populates this yet — a future task-parameter protocol would
     * thread its payload through here. Defaults live in the hooks module.
     */
    hookParams?: Record<string, unknown>;
    /**
     * Bypass the hash short-circuit: every source row (or group) runs through
     * mapping and the hooks even when its source hash is unchanged. The hash
     * table is still consulted for the conflict check and is never updated
     * here — combine with `dryRun` for a probe that re-evaluates everything
     * without touching herp or the baselines.
     */
    skipHashShortcut?: boolean;
    /**
     * Start no workflow in herp for the writes of this bulk run (the night sync, whose derived values
     * are rebuilt afterwards). Every create and update of the run asks for it, the writes of the
     * table hooks included. Needs the special permission `Special__content__skipWorkflowTriggering`.
     */
    skipWorkflowTriggering?: boolean;
}

/** Thrown by the mapping step when a `mandatory: true` field ends up missing. */
export class MandatoryFieldMissingError extends Error {
    constructor(public readonly field: string) {
        super(`mandatory field "${field}" missing`);
    }
}

export interface AdapterTableOptions {
    /** Per-page row count for bulk sync. Default 200. */
    batchSize?: number;
    /**
     * Conflict resolution policy when both sides changed since the last
     * synced baseline.
     *  - `skip` (default): record + warn, no overwrite.
     *  - `preferHerp`: the herp state wins — it is pushed into the source
     *    table (requires a fromHerp block) and the hashes are re-baselined.
     *  - `preferSource`: the source row wins — it is pushed into herp and
     *    the hashes are re-baselined. Resolving a conflict detected in the
     *    herp→table direction additionally requires `sources.main.byKey`
     *    (locating the source row by sync key), see {@link _resolveConflict}.
     */
    onConflict?: "skip" | "preferHerp" | "preferSource";
    /**
     * Loaded hooks module for this table (declared via the yml `hooks` key,
     * loaded by the orchestrator — see tableHooks.ts). Row-level tables only:
     * `deriveValues` runs after the yml mapping in the toHerp row path (bulk
     * and CDC single-item); aggregate item mappings do not invoke it.
     */
    hooks?: ITableHooksModule;
    /**
     * Runs the change events one record at a time. Sync shares one between all its tables, so two
     * tables writing the same record (a view and its base table) wait for each other too. Default:
     * one of the table's own.
     */
    changeRuns?: ChangeRuns;
}

/**
 * What {@link AdapterTable.syncItemToTable} actually did — callers such as
 * the dead-letter requeue must distinguish a real write from a silent no-op.
 *  - `written`: the source table was updated/inserted (a dry run that WOULD
 *    have written also reports `written`).
 *  - `unchanged`: hash short-circuit, the table already holds this state.
 *  - `conflict`: a two-sided conflict was counted and NOT resolved by a
 *    table write.
 *  - `skipped`: no fromHerp block or no extractable sync key.
 */
export type SyncItemToTableOutcome = "written" | "unchanged" | "conflict" | "skipped";

/**
 * What a bulk run with `deleteMissing` saw of its source: how many rows it read, the herp keys those
 * rows keep, how many rows had no readable key (which makes the run delete nothing), and the keys of
 * the rows the hooks dropped (a present query must not keep them).
 */
interface IRunPresence {
    rows: number;
    kept: Set<string>;
    unreadableKeys: number;
    dropped: Set<string>;
}

/**
 * Encapsulates one logical sync (one yml file = one SyncTable).
 *
 * The algorithm itself is adapter-agnostic: the engine only talks to the
 * generic {@link Adapter} interface. Concrete DB-specific work lives in the
 * adapter, not here. That means a new adapter (CSV, MySQL, …) immediately
 * inherits the full sync behaviour without reimplementing it.
 */
export default class AdapterTable {
    public readonly name: string;
    public readonly tableName: string;
    public readonly entity: string;
    public readonly syncOrder: number;
    public readonly definition: ISyncTable;

    protected adapter: Adapter;
    protected herp: IHerpClient;
    protected hashTable: HashTable;
    protected hashTableModel?: ModelStatic<HashModel>;
    protected valueFns: ValueFunctions;
    protected options: Required<Pick<AdapterTableOptions, "batchSize" | "onConflict">>;
    protected hooks?: ITableHooksModule;

    protected _status: ISyncTableStatus;
    private _changeUnsubscribe?: () => void;
    private _pendingChanges: Array<Promise<unknown>> = [];
    private readonly _changeRuns: ChangeRuns;
    /** The waiting tries of `retryLive`, each with the release of its pending entry. */
    private readonly _retryTimers = new Map<NodeJS.Timeout, () => void>();
    private _disposed = false;
    private _installFailed = false;
    /** Hook state: whatever prepareRun returned, valid for the current run. */
    private _hookState: unknown;
    private _hookStatePrepared = false;
    /** Key values of herp records matching `skip.filter`, prefetched for the duration of a bulk run. */
    private _skipKeys: Set<string> | undefined;
    /** The target entity's documents by herp-side sync key, prefetched for the duration of a bulk run. */
    private _docsByKey: Map<string, HerpContent> | undefined;
    /**
     * The herp client of a bulk run without workflow triggers, for the duration of that run. A
     * single-row sync that comes in while the run is in flight writes the same way.
     */
    private _quietHerp: IHerpClient | undefined;
    /** The aggregate tables whose `followParent` names this table, in syncOrder (wired by Sync). */
    private _followers: AdapterTable[] = [];

    constructor(
        definition: ISyncTable,
        adapter: Adapter,
        herp: IHerpClient,
        hashTable: HashTable,
        valueFns: ValueFunctions,
        options: AdapterTableOptions = {},
    ) {
        this.definition = definition;
        this.adapter = adapter;
        this.herp = herp;
        this.hashTable = hashTable;
        this.valueFns = valueFns;
        this.name = definition.name;
        this.tableName = definition.table;
        this.entity = definition.entity;
        this.syncOrder = definition.syncOrder ?? 1;
        this.options = {
            batchSize: options.batchSize ?? 200,
            onConflict: options.onConflict ?? "skip",
        };
        this.hooks = options.hooks;
        this._changeRuns = options.changeRuns ?? new ChangeRuns();

        // Initial state is "done" — "never run yet" must not look like
        // "currently busy" to the herp task UI, which polls every status and
        // only marks the task complete when no table is still working.
        this._status = {
            name: `${definition.serviceName}_${definition.name}`,
            numberOfElements: 0,
            processedElements: 0,
            donePercentage: 0,
            status: "done",
            conflicts: 0,
        };

        // Refuse fromHerp when adapter is read-only.
        if (definition.sync.fromHerp && !adapter.capabilities.write) {
            throw new Error(
                `SyncTable "${definition.name}" defines fromHerp but adapter "${adapter.name}" is read-only`,
            );
        }
    }

    public async init(): Promise<void> {
        this.hashTableModel = await this.hashTable.createHashtable(
            `${this.adapter.name}_${this.name}`,
        );

        // Subscribe to source-side changes if the adapter supports it.
        // An adapter whose install() failed at boot gets no subscription —
        // its change feed would only poll a dead source into console spam.
        if (this.adapter.capabilities.changeFeed && this.definition.sync.toHerp && !this._installFailed) {
            this._changeUnsubscribe = this.adapter.onChange(this.tableName, (ev) => this._runChange(ev.id, 0));
        }
    }

    /**
     * Run one change event. One record at a time: several events of a new source record must not
     * each create it. A row that missed a mandatory field is tried again after the next delay of
     * `retryLive` (try `attempt` + 1); a waiting try counts as pending, so a drain waits for it.
     */
    private _runChange(id: string, attempt: number): void {
        const scheduled = this._changeRuns.schedule(this._changeLockKey(id), `${this.name}:${id}`, async () => {
            await this.syncItemToHerp(id);
        });
        if (!scheduled) return;
        this._trackPending(
            scheduled.catch(async (e) => {
                const delay = this.definition.sync.toHerp?.retryLive?.[attempt];
                if (!(e instanceof MandatoryFieldMissingError) || delay === undefined || this._disposed) {
                    console.error(`syncItemToHerp(${id}) failed`, e);
                    return;
                }
                console.warn(`[${this.name}] ${id}: ${e.message}, trying again in ${delay} s`);
                await new Promise<void>((resolve) => {
                    const timer = setTimeout(() => {
                        this._retryTimers.delete(timer);
                        // The next try is pending before this one settles, so a drain keeps waiting.
                        if (!this._disposed) this._runChange(id, attempt + 1);
                        resolve();
                    }, delay * 1000);
                    this._retryTimers.set(timer, resolve);
                });
            }),
        );
    }

    /** Keep a change run in the pending list until it settled. */
    private _trackPending(p: Promise<unknown>): void {
        this._pendingChanges.push(p);
        p.finally(() => {
            const i = this._pendingChanges.indexOf(p);
            if (i >= 0) this._pendingChanges.splice(i, 1);
        });
    }

    /**
     * The record a change event of this table writes: the target entity and the source id, so the
     * tables of one entity keyed by the same id share it. An aggregate table writes its parent,
     * which the child id does not name; its rows only update and wait for their own table.
     */
    private _changeLockKey(id: string): string {
        return this.definition.sync.toHerp?.aggregate ? `${this.name}:${id}` : `${this.entity}:${id}`;
    }

    /**
     * Resolve once every change event currently in flight has completed.
     * Lets tests deterministically wait for push-driven syncs to settle.
     */
    public async drainPendingChanges(): Promise<void> {
        while (this._pendingChanges.length > 0) {
            await Promise.allSettled([...this._pendingChanges]);
        }
    }

    public async dispose(): Promise<void> {
        this._changeUnsubscribe?.();
        // Waiting tries of `retryLive` are dropped.
        this._disposed = true;
        for (const [timer, release] of this._retryTimers) {
            clearTimeout(timer);
            release();
        }
        this._retryTimers.clear();
    }

    public status(): ISyncTableStatus {
        const snapshot = { ...this._status };
        // Normalise: "done" implies 100% progress regardless of the row-level
        // counter (which can stay at 0 for empty tables or never-ran ones).
        if (snapshot.status === "done") snapshot.donePercentage = 100;
        return snapshot;
    }

    /** True when this table participates in `syncAll` (i.e. has a toHerp block). */
    public get participatesInSyncAll(): boolean {
        return !!this.definition.sync.toHerp;
    }

    /**
     * Reset the per-table progress so a new bulk sync starts at 0%.
     * Called once up-front by `Sync.syncAll` for every participating table,
     * so the aggregate progress climbs smoothly from 0% to 100% instead of
     * starting at 100% (every table "done from boot") and dipping as each
     * table is enqueued one by one.
     */
    public resetForBulkSync(): void {
        this._status = {
            ...this._status,
            processedElements: 0,
            donePercentage: 0,
            status: "idle",
            error: undefined,
            syncStart: undefined,
            syncEnd: undefined,
            duration: undefined,
            conflicts: 0,
            rowErrors: 0,
            rowErrorSamples: [],
            creates: 0,
            updates: 0,
            skips: 0,
            hookSkips: 0,
            filterSkips: 0,
            missingSkips: 0,
            deletes: 0,
            reportPath: undefined,
            reportRows: undefined,
        };
    }

    /** Attach the written run-report file to the status (see Sync). */
    public setReportInfo(path: string, rows: number): void {
        this._status.reportPath = path;
        this._status.reportRows = rows;
    }

    /**
     * Called by the orchestrator when the source adapter's install() failed
     * at boot: the failure is surfaced in this table's status (so task/status
     * output shows WHY nothing syncs instead of looking healthy) and the
     * change-feed subscription is suppressed in {@link init}.
     */
    public markAdapterInstallFailed(error: string): void {
        this._installFailed = true;
        this._status.status = "error";
        this._status.error = `adapter "${this.adapter.name}" install failed: ${error}`;
    }

    // ── core algorithm ───────────────────────────────────────────────────

    /** Map one source-row into a herp-side values object. */
    public async mapRowToHerp(
        row: Record<string, unknown>,
        report?: IReportSink,
    ): Promise<Record<string, unknown> | undefined> {
        if (!this.definition.sync.toHerp) return undefined;
        return this._mapEntries(this.definition.sync.toHerp.mapping ?? [], row, report);
    }

    /**
     * Run a set of mapping entries over one source row (toHerp direction).
     * Shared by the row mapping and the aggregate item mapping.
     * Throws {@link MandatoryFieldMissingError} when a mandatory field is missing.
     */
    private async _mapEntries(
        mapping: Array<IMappingEntry>,
        row: Record<string, unknown>,
        report?: IReportSink,
    ): Promise<Record<string, unknown>> {
        const output: Record<string, unknown> = {};

        for (const map of mapping) {
            const rawValue = pickValue(row, map);
            // valueBefore is the value a previous mapping entry already wrote
            // to the same herp path — chained addStrings entries build on it.
            const valueBefore = _.get(output, map.herp);
            const finalValue = await this._applyTransforms(map.transform, rawValue, valueBefore, row, "toHerp", !!map.mandatory, { report });
            if (isPresent(finalValue)) {
                _.set(output, map.herp, finalValue);
            } else if (finalValue === null) {
                // An explicit null from a transform CLEARS the field: it travels to herp as
                // null and overrides whatever the stored document (or an earlier chained
                // entry) holds — undefined / "" merely leave the field alone.
                _.set(output, map.herp, null);
            }
        }

        // mandatory check — a cleared field is a missing one
        for (const map of mapping.filter((m) => m.mandatory)) {
            if (!_.has(output, map.herp) || _.get(output, map.herp) === null) {
                throw new MandatoryFieldMissingError(map.herp);
            }
        }
        return output;
    }

    public async mapValuesToTable(
        values: Record<string, unknown>,
        report?: IReportSink,
    ): Promise<{ fieldObject: Record<string, unknown>; setExpressions: string[]; params: unknown[] } | undefined> {
        if (!this.definition.sync.fromHerp) return undefined;
        const fromHerp = this.definition.sync.fromHerp;

        // The mapping writes into a FRESH object — `defaultData` is a
        // placeholder for UNMAPPED columns, not a chain seed. Seeding the
        // accumulator with it made chained addStrings entries concatenate
        // onto the default value; it is merged afterwards for still-unset
        // columns only.
        const fieldObject: Record<string, unknown> = {};
        const setExpressions: string[] = [];
        const params: unknown[] = [];
        // Columns claimed by an explicit mapping entry — a transformer-emitted
        // extra may never overwrite (or duplicate in SQL) one of these.
        const mappedColumns = new Set(fromHerp.mapping.map((m) => m.column));

        for (const map of fromHerp.mapping) {
            const raw = _.get(values, map.herp);
            // Transformers may emit additional columns beside the mapped one
            // (e.g. measure writing the external unit key); they are applied
            // only when the main value made it into the row.
            const extras: Array<{ column: string; value: unknown }> = [];
            const finalValue = await this._applyTransforms(map.transform, raw, fieldObject[map.column], values, "toTable", !!map.mandatory, {
                report,
                emitColumn: (column, value) => extras.push({ column, value }),
            });
            if (!isPresent(finalValue)) continue;

            fieldObject[map.column] = finalValue;
            setExpressions.push(`${map.column}=${map.sqlCommand ? map.sqlCommand : "?"}`);
            if (!map.sqlCommand) params.push(finalValue);

            for (const extra of extras) {
                if (!isPresent(extra.value)) continue;
                // Collision guard: an extra targeting a column an explicit
                // mapping entry claims (or one another extra already set)
                // would produce `SET X=?, ..., X=?`. The mapping entry wins.
                if (mappedColumns.has(extra.column) || extra.column in fieldObject) {
                    console.warn(
                        `[${this.name}] transformer column "${extra.column}" collides with a mapping entry — extra dropped, the mapping entry wins`,
                    );
                    continue;
                }
                fieldObject[extra.column] = extra.value;
                setExpressions.push(`${extra.column}=?`);
                params.push(extra.value);
            }
        }

        // defaultData: placeholder values for columns nothing mapped —
        // applied to inserts only (fieldObject), never to the UPDATE set.
        for (const [column, value] of Object.entries(fromHerp.defaultData ?? {})) {
            if (!(column in fieldObject)) fieldObject[column] = value;
        }

        return { fieldObject, setExpressions, params };
    }

    private async _applyTransforms(
        transformers: Array<Transformers> | undefined,
        startValue: unknown,
        /**
         * The value already produced for the SAME target field by a previous
         * mapping entry (NOT the whole output object — passing the object here
         * was the regression that made chained addStrings emit
         * "[object Object]…").
         */
        valueBefore: unknown,
        row: Record<string, unknown>,
        direction: "toHerp" | "toTable",
        mandatory: boolean,
        hooks: { report?: IReportSink; emitColumn?: (column: string, value: unknown) => void } = {},
    ): Promise<unknown> {
        let value = startValue;
        if (!transformers || transformers.length === 0) return value;
        const ctx: TransformContext = {
            direction,
            adapter: this.adapter,
            herp: this._writer,
            valueFns: this.valueFns,
            mandatory,
            report: hooks.report,
            emitColumn: hooks.emitColumn,
        };
        for (const t of transformers) {
            if (t.direction !== direction && t.direction !== "both") continue;
            value = await transform(t, ctx, value, valueBefore, row);
        }
        return value;
    }

    // ── one-by-one sync ──────────────────────────────────────────────────

    /** The stringified herp-side sync key of a values object, if extractable. */
    public herpKeyOf(values: Record<string, unknown>): string | undefined {
        const fromHerp = this.definition.sync.fromHerp;
        if (!fromHerp) return undefined;
        const raw = _.get(values, fromHerp.keys.herp);
        return raw === undefined || raw === null ? undefined : String(raw);
    }

    public async syncItemToHerp(
        id: string | number,
        opts: SyncRunOptions = {},
    ): Promise<Record<string, unknown> | undefined> {
        const toHerp = this.definition.sync.toHerp;
        if (!toHerp) return undefined;

        const row = await this.adapter.getById(toHerp.sources.main.id, id);
        if (!row) return undefined;

        // Aggregation: a child-row change re-aggregates its whole parent group.
        if (toHerp.aggregate) {
            const groupKey = row[toHerp.aggregate.groupBy];
            if (groupKey === undefined || groupKey === null) return undefined;
            const rows = await this._fetchGroupRows(toHerp, groupKey);
            return this._syncGroupToHerp(groupKey, rows, opts);
        }

        const written = await this._syncRowToHerp(String(id), row, opts);
        await this._syncFollowers(row[toHerp.keys.column], opts);
        return written;
    }

    /**
     * Lets an aggregate table follow this row table (`aggregate.followParent`): after a single row
     * of this table synced, the follower collects the group of that row's key. Sync wires the
     * followers in their syncOrder.
     */
    public addFollower(table: AdapterTable): void {
        this._followers.push(table);
    }

    /** Collect one group of this aggregate table again, fetched through `byGroup`. */
    public async syncGroupToHerp(
        groupKey: unknown,
        opts: SyncRunOptions = {},
    ): Promise<Record<string, unknown> | undefined> {
        const toHerp = this.definition.sync.toHerp;
        if (!toHerp?.aggregate) throw new Error(`SyncTable "${this.name}" has no aggregate, so it has no groups to collect`);
        const rows = await this._fetchGroupRows(toHerp, groupKey);
        return this._syncGroupToHerp(groupKey, rows, opts);
    }

    /**
     * The followers collect the children of the row that just synced, one after the other, so
     * each finds the parent written. A failing follower is logged and does not stop the next one:
     * one child table must not wait for another.
     */
    private async _syncFollowers(key: unknown, opts: SyncRunOptions): Promise<void> {
        if (key === undefined || key === null || this._followers.length === 0) return;
        for (const follower of this._followers) {
            try {
                await follower.syncGroupToHerp(key, opts);
            } catch (e) {
                console.error(`[${follower.name}] following ${this.name} ${String(key)} failed:`, e);
            }
        }
    }

    public async syncItemToTable(
        values: Record<string, unknown>,
        opts: SyncRunOptions = {},
    ): Promise<SyncItemToTableOutcome> {
        const fromHerp = this.definition.sync.fromHerp;
        if (!fromHerp) return "skipped";
        const id = this.herpKeyOf(values);
        if (!id) return "skipped";

        const check = this.hashTableModel
            ? await this.hashTable.inspect(this.hashTableModel, id, { herp: values })
            : undefined;
        if (check && !check.herpChanged && check.previous?.table && !opts.skipHashShortcut) {
            this._status.skips = (this._status.skips ?? 0) + 1;
            return "unchanged";
        }

        // Two-sided conflict check: only possible when a sync baseline exists
        // and the source row can be read back (needs a toHerp block).
        const toHerp = this.definition.sync.toHerp;
        if (toHerp && this.hashTableModel && check?.previous?.tableBase && check.previous.herpBase) {
            const located = await this._findSourceRow(toHerp, id);
            if (located) {
                const full = await this.hashTable.inspect(this.hashTableModel, id, {
                    source: located.row,
                    herp: values,
                    previous: check.previous,
                });
                if (full.conflict) {
                    const resolution = await this._resolveConflict("toTable", id, located, opts);
                    if (resolution === "handled") return "conflict";
                    // fall through: the herp state wins — overwrite the table below.
                }
            }
        }

        await this._pushValuesToTable(id, values, opts);
        return "written";
    }

    /**
     * Locate the source row for a SYNC KEY value. Uses the dedicated
     * `sources.main.byKey` lookup when configured (`%value%` = key); falls
     * back to the `id` query, which is only correct when the sync key IS the
     * source PK. `byKey` in the result tells callers whether the row was
     * genuinely located by the sync key — conflict resolution that copies the
     * row into herp requires that guarantee (see {@link _resolveConflict}).
     */
    private async _findSourceRow(
        toHerp: ISyncTableToHerp,
        key: string,
    ): Promise<{ row: Record<string, unknown>; byKey: boolean } | undefined> {
        if (toHerp.sources.main.byKey) {
            const rows = await this.adapter.lookup(toHerp.sources.main.byKey, { value: key });
            return rows[0] ? { row: rows[0], byKey: true } : undefined;
        }
        const row = await this.adapter.getById(toHerp.sources.main.id, key);
        return row ? { row, byKey: false } : undefined;
    }

    /**
     * Single owner of the onConflict policy table for BOTH directions —
     * counting, dry-run short-circuit, preconditions and the cross-direction
     * writes live here so the two detection sites cannot drift apart.
     *
     * Returns `"overwrite"` when the side the CALLER is currently syncing
     * wins (the caller proceeds with its own write path, which carries the
     * report sink, dry-run handling and row-error recording), `"handled"`
     * when the conflict was skipped or resolved by writing the other side.
     */
    private async _resolveConflict(
        direction: "toHerp" | "toTable",
        id: string,
        sides: {
            /** raw herp doc — the winning payload for preferHerp in the toHerp direction */
            doc?: HerpContent;
            /** loaded source row — the winning payload for preferSource in the toTable direction */
            row?: Record<string, unknown>;
            /** whether `row` was located via the sync key (`sources.main.byKey`) */
            byKey?: boolean;
        },
        opts: SyncRunOptions,
    ): Promise<"overwrite" | "handled"> {
        this._status.conflicts = (this._status.conflicts ?? 0) + 1;
        // A dry run only counts the conflict — resolving it would write.
        if (opts.dryRun) return "handled";

        switch (this.options.onConflict) {
            case "skip":
                console.warn(`[${this.name}] row ${id}: conflict, skipping`);
                return "handled";
            case "preferSource": {
                if (direction === "toHerp") return "overwrite";
                // toTable: the source row wins — push it into herp and
                // re-baseline. Only safe when the row was located by the SYNC
                // KEY: the `id` fallback binds the herp key into a PK query
                // and can load an UNRELATED row (data corruption).
                if (!sides.row || !sides.byKey) {
                    console.warn(
                        `[${this.name}] row ${id}: onConflict=preferSource needs sources.main.byKey to locate the source row by sync key — conflict left unresolved`,
                    );
                    return "handled";
                }
                await this._syncRowToHerp(id, sides.row, opts, { bypassConflictCheck: true });
                return "handled";
            }
            case "preferHerp": {
                if (direction === "toTable") return "overwrite";
                // toHerp: the herp state wins — push it back into the table.
                if (!this.definition.sync.fromHerp) {
                    console.warn(
                        `[${this.name}] row ${id}: onConflict=preferHerp needs a fromHerp block, skipping`,
                    );
                    return "handled";
                }
                if (!sides.doc) return "handled";
                await this._pushValuesToTable(id, sides.doc.values, opts);
                return "handled";
            }
        }
    }

    /**
     * Resolve the hooks-module run state. A bulk run prepares eagerly at run
     * start (see {@link syncAllToHerpStart}); a CDC-driven single-item sync
     * prepares lazily on first use and reuses the state until the next bulk
     * run re-prepares it. No-op (undefined state) without a prepareRun hook.
     */
    private async _ensureHookState(opts: SyncRunOptions): Promise<unknown> {
        if (!this.hooks?.prepareRun) return undefined;
        if (this._hookStatePrepared) return this._hookState;
        this._hookState = await this.hooks.prepareRun({
            adapter: this.adapter,
            herp: this._writer,
            report: opts.report?.scoped(this.name, "toHerp", "prepareRun"),
            params: opts.hookParams ?? {},
            engine: tableHookEngine,
        });
        this._hookStatePrepared = true;
        return this._hookState;
    }

    /**
     * Change-check + conflict-resolve + write for one source row.
     * Shared by {@link syncItemToHerp} and the bulk sync loop.
     * Row-level failures are recorded in the status and re-thrown.
     */
    private async _syncRowToHerp(
        id: string,
        row: Record<string, unknown>,
        opts: SyncRunOptions = {},
        flags: {
            bypassConflictCheck?: boolean;
            /**
             * Called when the hooks drop the row (`skip: true`), for the bulk run's `deleteMissing`.
             * `keep` is the hook's `keep: true`: the row's record stays.
             */
            onHookSkip?: (keep: boolean) => void;
        } = {},
    ): Promise<Record<string, unknown> | undefined> {
        const toHerp = this.definition.sync.toHerp;
        if (!toHerp) return undefined;
        // createOnly (append-only targets without a herp-side key field):
        // no key extraction, no existing-doc lookup, no conflict check —
        // idempotency rests SOLELY on the source hash below.
        const createOnly = toHerp.createOnly === true;
        const herpKeyField = toHerp.keys.herp;
        if (!createOnly && !herpKeyField) {
            // validateSyncTable enforces this; guards hand-built definitions.
            throw new Error(`SyncTable "${this.name}": keys.herp is required unless createOnly is set`);
        }
        const sink = opts.report?.scoped(this.name, "toHerp", id);

        let mapped: Record<string, unknown> | undefined;
        try {
            const check = this.hashTableModel
                ? await this.hashTable.inspect(this.hashTableModel, id, { source: row })
                : undefined;
            if (check && !check.sourceChanged && check.previous?.herp && !opts.skipHashShortcut) {
                this._status.skips = (this._status.skips ?? 0) + 1;
                return undefined;
            }

            mapped = await this.mapRowToHerp(row, sink);
            if (!mapped) return undefined;

            let keyValue: unknown;
            if (!createOnly && herpKeyField) {
                keyValue = mapped[herpKeyField];
                if (keyValue === undefined || keyValue === null) return undefined;
            }

            // Manual-curation guard (`skip.filter`): a row whose existing herp
            // record matches is never written and gets NO hash baseline, so
            // clearing the flag makes it sync again on the next run.
            if (!createOnly && herpKeyField && (await this._isSkippedByFilter(toHerp, herpKeyField, keyValue))) {
                this._status.filterSkips = (this._status.filterSkips ?? 0) + 1;
                return undefined;
            }

            // updateOnly: another table creates the records. A row without one is skipped with NO
            // hash baseline, so it syncs as soon as the record exists.
            let doc: HerpContent | undefined;
            if (toHerp.updateOnly === true && herpKeyField) {
                doc = await this._findHerpDoc(herpKeyField, keyValue);
                if (!doc) {
                    this._status.missingSkips = (this._status.missingSkips ?? 0) + 1;
                    sink?.add({
                        kind: "recordMissing",
                        field: herpKeyField,
                        value: keyValue,
                        message: `no record with ${herpKeyField} ${String(keyValue)} yet, row skipped (updateOnly)`,
                    });
                    return undefined;
                }
            }

            // Table hooks: deriveValues runs AFTER the yml mapping, sees the
            // raw row, the mapped values and the existing raw herp doc, and
            // its returned values are merged over the mapped ones (top-level
            // keys, hook wins). `skip: true` drops the row without a write.
            // Note: rows short-circuited by the source hash above never reach
            // this point — derivations that depend on data OUTSIDE the source
            // row (e.g. usage windows) only refresh after clearing the hash
            // table (or when the row itself changed), unless the run sets
            // `skipHashShortcut` (probe runs).
            if (this.hooks?.deriveValues) {
                const state = await this._ensureHookState(opts);
                if (!createOnly && herpKeyField && !doc) doc = await this._findHerpDoc(herpKeyField, keyValue);
                const derived = await this.hooks.deriveValues({
                    row,
                    mapped,
                    existing: doc,
                    state,
                    report: sink,
                });
                if (derived?.skip) {
                    this._status.hookSkips = (this._status.hookSkips ?? 0) + 1;
                    flags.onHookSkip?.(derived.keep === true);
                    return undefined;
                }
                if (derived?.values) mapped = { ...mapped, ...derived.values };
            }

            // Two-sided conflict check: only meaningful once a baseline from a
            // previous successful sync exists — first-time syncs cannot conflict.
            // `bypassConflictCheck` is set when _resolveConflict already decided
            // the source wins and calls back in to perform the write.
            if (!createOnly && herpKeyField && !flags.bypassConflictCheck && this.hashTableModel && check?.previous?.tableBase && check.previous.herpBase) {
                if (!doc) doc = await this._findHerpDoc(herpKeyField, keyValue);
                if (doc) {
                    const full = await this.hashTable.inspect(this.hashTableModel, id, {
                        source: row,
                        herp: doc.values,
                        previous: check.previous,
                    });
                    if (full.conflict) {
                        const resolution = await this._resolveConflict("toHerp", id, { doc }, opts);
                        if (resolution === "handled") return undefined;
                        // fall through: the source wins — overwrite herp below.
                    }
                }
            }

            if (!createOnly && herpKeyField && !doc) doc = await this._findHerpDoc(herpKeyField, keyValue);
            const written = await this._writeHerp(doc, mapped, toHerp.defaultData, opts.dryRun);
            if (this.hashTableModel && !opts.dryRun) {
                // Baseline = the document as the api STORED it (_writeHerp hands
                // the write response back, server-computed fields such as a
                // measure's baseAmount included) — exactly the RAW representation
                // the conflict check reads later, so no re-fetch is needed. For
                // createOnly documents the baseline is the created payload, which
                // is fine because nothing ever compares against it beyond "a
                // baseline exists".
                await this.hashTable.recordSourceSync(this.hashTableModel, id, row, written);
            }
            return written;
        } catch (rowErr) {
            if (rowErr instanceof MandatoryFieldMissingError) {
                sink?.add({ kind: "mandatoryMiss", field: rowErr.field, message: rowErr.message });
            }
            this._recordRowError(id, rowErr, mapped);
            throw rowErr;
        }
    }

    /** Conflict-free push of herp values into the source table, re-baselining afterwards. */
    private async _pushValuesToTable(
        id: string,
        values: Record<string, unknown>,
        opts: SyncRunOptions = {},
    ): Promise<void> {
        const fromHerp = this.definition.sync.fromHerp;
        if (!fromHerp) return;

        const sink = opts.report?.scoped(this.name, "toTable", id);
        const mapped = await this.mapValuesToTable(values, sink);
        if (!mapped) return;

        const exists = await this.adapter.exists(fromHerp.destination.exists, id);
        if (exists) {
            this._status.updates = (this._status.updates ?? 0) + 1;
            if (opts.dryRun) return;
            await this.adapter.update(fromHerp.destination.update, mapped.setExpressions, mapped.params, id);
        } else {
            this._status.creates = (this._status.creates ?? 0) + 1;
            if (opts.dryRun) return;
            await this.adapter.insert(fromHerp.destination.insert, mapped.fieldObject);
        }

        // refresh source hash so the next iteration sees a settled state.
        if (this.definition.sync.toHerp && this.hashTableModel) {
            const located = await this._findSourceRow(this.definition.sync.toHerp, id);
            if (located) {
                // Baseline the herp side from the RAW stored document (the
                // representation the toHerp conflict check hashes), not from
                // the delivered values which may be populated.
                const rawKey = _.get(values, fromHerp.keys.herp);
                const rawDoc = await this._findHerpDoc(fromHerp.keys.herp, rawKey);
                await this.hashTable.recordHerpSync(this.hashTableModel, id, rawDoc?.values ?? values, located.row);
            }
        }
    }

    // ── bulk sync ────────────────────────────────────────────────────────

    public async syncAllToHerpEnqueue(): Promise<ISyncTableStatus> {
        if (this._status.status === "busy") return this._status;
        const toHerp = this.definition.sync.toHerp;
        if (!toHerp) return this._status;

        // Full per-run reset (counters, row errors, report info, error) — a
        // partial reset here left stale rowErrors / reportPath from the
        // previous run visible to operators.
        this.resetForBulkSync();
        const counted = await this._countSource(toHerp.sources.main.count);
        if (counted === undefined) return this._status; // errored, see _countSource
        this._status.numberOfElements = counted;
        return this._status;
    }

    public async syncAllToHerpStart(opts: SyncRunOptions = {}): Promise<ISyncTableStatus> {
        if (this._status.status === "busy") return this._status;
        const toHerp = this.definition.sync.toHerp;
        if (!toHerp) return this._status;

        // Full per-run reset — every run path (syncAll, syncByTable, direct
        // call) starts from a clean status. See syncAllToHerpEnqueue.
        this.resetForBulkSync();
        const counted = await this._countSource(toHerp.sources.main.count);
        if (counted === undefined) return this._status; // errored, see _countSource
        this._status.numberOfElements = counted;
        this._status.status = "busy";
        this._status.syncStart = new Date();

        // Every bulk run re-prepares the hooks state (usage windows etc. are
        // per-run facts); a failing prepareRun fails the whole run loudly.
        this._hookState = undefined;
        this._hookStatePrepared = false;
        // Before the hooks prepare: they keep the client they get for the writes of the run.
        this._quietHerp = opts.skipWorkflowTriggering ? withoutWorkflowTriggering(this.herp) : undefined;

        try {
            await this._ensureHookState(opts);
            // The skip filter is resolved ONCE per bulk run (one paged list
            // instead of a lookup per row); single-row syncs ask herp per row.
            this._skipKeys = await this._collectSkipKeys(toHerp);
            // … and the target documents (one paged list instead of a key
            // lookup per row / group).
            this._docsByKey = await this._collectDocsByKey(toHerp);
            const presence: IRunPresence | undefined = this._deletesMissing(toHerp, opts)
                ? { rows: 0, kept: new Set(), unreadableKeys: 0, dropped: new Set() }
                : undefined;
            if (toHerp.aggregate) {
                await this._syncAggregatedBulk(toHerp, toHerp.aggregate, opts);
            } else {
                await this._syncRowsBulk(toHerp, opts, presence);
            }
            // Reached only when every source row was read: a failing page throws past this point.
            if (presence) await this._deleteMissing(toHerp, presence, opts);

            this._status.status = "done";
            this._status.syncEnd = new Date();
            this._status.duration = this._status.syncStart
                ? Math.round(
                      ((this._status.syncEnd.getTime() - this._status.syncStart.getTime()) / 60000) *
                          10,
                  ) / 10
                : 0;
        } catch (e) {
            this._status.status = "error";
            this._status.error = describeError(e);
            this._status.syncEnd = new Date();
        } finally {
            this._skipKeys = undefined;
            this._docsByKey = undefined;
            await this._finishHookRun();
            this._quietHerp = undefined;
            // A dry run / probe prepared its state with its own parameters
            // (e.g. `probe: true`), a quiet run with the client that starts no
            // workflow; drop it so a later CDC-driven single-item sync prepares
            // again with real parameters instead of reusing it.
            if (opts.dryRun || opts.skipHashShortcut || opts.skipWorkflowTriggering) {
                this._hookState = undefined;
                this._hookStatePrepared = false;
            }
        }
        return this._status;
    }

    /**
     * Call the hooks module's optional `finishRun` once per bulk run, after
     * the row loop, on success and on failure alike (the error message is
     * handed over on the failure path). Never for single-item CDC syncs. A
     * throwing finishRun is logged — it never changes the run's outcome.
     */
    private async _finishHookRun(): Promise<void> {
        if (!this.hooks?.finishRun) return;
        const error = this._status.status === "error" ? this._status.error : undefined;
        try {
            await this.hooks.finishRun(this._hookState, error);
        } catch (e) {
            console.error(`[${this.name}] hooks.finishRun failed:`, describeError(e));
        }
    }

    /**
     * Count the source rows for a bulk run. A failing count (source DB down)
     * is captured into the table status — the run paths then surface an
     * "error" state to task/status consumers instead of rejecting with a raw
     * driver error. Returns undefined on failure.
     */
    private async _countSource(countQuery: string): Promise<number | undefined> {
        try {
            return await this.adapter.count(countQuery);
        } catch (e) {
            this._status.status = "error";
            this._status.error = describeError(e);
            this._status.syncEnd = new Date();
            return undefined;
        }
    }

    /**
     * Shared pagination over an `all`-style query, one batch of rows at a
     * time. Single owner of the skip/limit loop for every bulk consumer.
     */
    private async *_pageRows(query: string): AsyncGenerator<Array<Record<string, unknown>>> {
        const batch = this.options.batchSize;
        let skip = 0;
        while (true) {
            const rows = await this.adapter.pageAll(query, skip, batch);
            if (!rows || rows.length === 0) return;
            yield rows;
            if (rows.length < batch) return;
            skip += batch;
        }
    }

    /**
     * The classic row-by-row bulk loop (non-aggregated tables). With `presence` (a `deleteMissing`
     * run) every row read is noted, see {@link _notePresence}.
     */
    private async _syncRowsBulk(toHerp: ISyncTableToHerp, opts: SyncRunOptions, presence?: IRunPresence): Promise<void> {
        const numberOfElements = this._status.numberOfElements;
        let rowNr = 0;

        for await (const rows of this._pageRows(toHerp.sources.main.all)) {
            for (const row of rows) {
                rowNr++;
                this._status.processedElements = rowNr;
                this._status.donePercentage = numberOfElements
                    ? Math.round((rowNr / numberOfElements) * 100)
                    : 0;
                this._status.duration = this._status.syncStart
                    ? Math.round(
                          ((new Date().getTime() - this._status.syncStart.getTime()) / 60000) * 10,
                      ) / 10
                    : 0;

                const id = String(row[toHerp.keys.column]);
                let hookDropped = false;
                try {
                    await this._syncRowToHerp(id, row, opts, {
                        onHookSkip: (keep) => {
                            hookDropped = !keep;
                        },
                    });
                } catch {
                    // row error already recorded by _syncRowToHerp;
                    // the bulk sync continues with the next row.
                }
                if (presence) await this._notePresence(toHerp, presence, row, hookDropped);
            }
        }
    }

    // ── deleteMissing ────────────────────────────────────────────────────

    /**
     * Whether this bulk run deletes the records whose row is gone: a real run of a row table with
     * `deleteMissing`. Never a dry run, and never a run without the hash short-circuit (a probe
     * re-evaluates, it does not sync). Single-row syncs never get here.
     */
    private _deletesMissing(toHerp: ISyncTableToHerp, opts: SyncRunOptions): boolean {
        return (
            toHerp.deleteMissing === true &&
            !toHerp.aggregate &&
            toHerp.createOnly !== true &&
            !!toHerp.keys.herp &&
            !opts.dryRun &&
            !opts.skipHashShortcut
        );
    }

    /**
     * Note one source row read by a `deleteMissing` run. The row keeps its herp key whatever its sync
     * did (written, unchanged, filter-skipped, in conflict, in error), because its source row is
     * there. A row the hooks dropped (`skip: true`) keeps nothing: its record counts as missing.
     * A row dropped with `keep: true` as well keeps its key like any other row. With a present query
     * the key of a dropped row is noted, so the present query does not keep it either.
     */
    private async _notePresence(
        toHerp: ISyncTableToHerp,
        presence: IRunPresence,
        row: Record<string, unknown>,
        hookDropped: boolean,
    ): Promise<void> {
        presence.rows++;
        if (hookDropped) {
            if (toHerp.sources.main.present === undefined) return;
            const dropped = await this._herpKeyOfRow(toHerp, row);
            if (dropped !== undefined) presence.dropped.add(dropped);
            return;
        }
        const key = await this._herpKeyOfRow(toHerp, row);
        if (key === undefined) presence.unreadableKeys++;
        else presence.kept.add(key);
    }

    /**
     * The herp key of one source row, from the mapping entries that write `keys.herp` (an unchanged
     * row never runs the full mapping). Undefined when it has no value or its mapping fails.
     */
    private async _herpKeyOfRow(toHerp: ISyncTableToHerp, row: Record<string, unknown>): Promise<string | undefined> {
        const keyField = toHerp.keys.herp;
        if (!keyField) return undefined;
        const entries = (toHerp.mapping ?? []).filter((entry) => entry.herp === keyField);
        try {
            // No report sink: the row's own sync already reported whatever went wrong with it.
            const value = (await this._mapEntries(entries, row))[keyField];
            return isPresent(value) ? String(value) : undefined;
        } catch {
            return undefined;
        }
    }

    /**
     * The `deleteMissing` step after a complete bulk run: delete every active record of the entity
     * that carries the sync key when no row of the run kept that key. Records without the key and
     * records matching `skip.filter` stay. A run that read no row, or a row whose key could not be
     * read, deletes nothing and says why in the run report. With a present query the rows it lists
     * keep their records too (except rows the hooks dropped in the run); a present query that lists
     * no row, or a row without a readable key, deletes nothing. The deletes go through the run's
     * writer, so a run without workflows deletes without them too. Each one is counted and reported.
     */
    private async _deleteMissing(toHerp: ISyncTableToHerp, presence: IRunPresence, opts: SyncRunOptions): Promise<void> {
        const keyField = toHerp.keys.herp;
        if (!keyField) return;
        const refuse = (message: string) => {
            console.warn(`[${this.name}] deleteMissing: ${message}`);
            opts.report?.add({ table: this.name, direction: "toHerp", rowId: "", kind: "deleteMissingSkipped", field: keyField, message });
        };
        if (presence.rows === 0) {
            refuse("no source rows were read in this run, nothing deleted");
            return;
        }
        if (presence.unreadableKeys > 0) {
            const count = presence.unreadableKeys;
            refuse(`${count} row${count === 1 ? "" : "s"} without a readable ${keyField}, nothing deleted`);
            return;
        }
        if (toHerp.sources.main.present !== undefined) {
            const rows = await this.adapter.lookup(toHerp.sources.main.present, {});
            if (rows.length === 0) {
                refuse("the present query listed no rows, nothing deleted");
                return;
            }
            let unreadable = 0;
            for (const row of rows) {
                const key = await this._herpKeyOfRow(toHerp, row);
                if (key === undefined) unreadable++;
                else if (!presence.dropped.has(key)) presence.kept.add(key);
            }
            if (unreadable > 0) {
                refuse(`${unreadable} row${unreadable === 1 ? "" : "s"} of the present query without a readable ${keyField}, nothing deleted`);
                return;
            }
        }

        // Collect first, delete afterwards: deleting while paging would shift the pages.
        const missing = new Map<string, string>();
        await this._forEachRawDoc(keyField, undefined, (doc) => {
            const value = doc.values?.[keyField];
            if (!isPresent(value)) return;
            const key = String(value);
            if (presence.kept.has(key) || this._skipKeys?.has(key)) return;
            missing.set(doc._hid, key);
        });

        for (const [hid, key] of missing) {
            try {
                await this._writer.delete(hid);
            } catch (e) {
                this._recordRowError(key, e);
                continue;
            }
            this._status.deletes = (this._status.deletes ?? 0) + 1;
            opts.report?.add({
                table: this.name,
                direction: "toHerp",
                rowId: key,
                kind: "deleteMissing",
                field: keyField,
                value: hid,
                message: `record deleted: no source row of this run kept ${keyField} ${key}`,
            });
        }
    }

    // ── child-table aggregation ──────────────────────────────────────────

    /**
     * Bulk aggregation in two passes so memory stays O(distinct keys):
     * pass 1 pages the main query collecting only the DISTINCT group-key set
     * (never materialising all rows), pass 2 fetches each group via the
     * mandatory `byGroup` query and syncs it.
     */
    private async _syncAggregatedBulk(
        toHerp: ISyncTableToHerp,
        aggregate: ISyncTableAggregate,
        opts: SyncRunOptions,
    ): Promise<void> {
        const keys = new Map<string, unknown>();
        for await (const rows of this._pageRows(toHerp.sources.main.all)) {
            for (const row of rows) {
                const key = row[aggregate.groupBy];
                if (key === undefined || key === null) continue;
                if (!keys.has(String(key))) keys.set(String(key), key);
            }
        }

        let processed = 0;
        for (const [keyString, key] of keys) {
            let rows: Array<Record<string, unknown>>;
            try {
                rows = await this._fetchGroupRows(toHerp, key);
            } catch (e) {
                // A failing byGroup fetch is recorded here — _syncGroupToHerp
                // records its own errors.
                this._recordRowError(keyString, e);
                continue;
            }
            processed += rows.length;
            this._status.processedElements = processed;
            this._status.donePercentage = this._status.numberOfElements
                ? Math.round((processed / this._status.numberOfElements) * 100)
                : 0;
            try {
                await this._syncGroupToHerp(key, rows, opts);
            } catch {
                // group error already recorded by _syncGroupToHerp;
                // the bulk sync continues with the next group.
            }
        }
    }

    /** Every child row of one group via the mandatory `sources.main.byGroup`. */
    private async _fetchGroupRows(
        toHerp: ISyncTableToHerp,
        groupKey: unknown,
    ): Promise<Array<Record<string, unknown>>> {
        const byGroup = toHerp.sources.main.byGroup;
        if (!byGroup) {
            // validateSyncTable enforces byGroup for aggregate tables; this
            // guards hand-built definitions. The old full-table-scan fallback
            // is gone on purpose — it silently rescanned everything per group.
            throw new Error(`SyncTable "${this.name}": sources.main.byGroup is required for aggregation`);
        }
        return this.adapter.lookup(byGroup, { value: groupKey });
    }

    /**
     * Aggregate one group of child rows into the parent's array field:
     * sort, map each row through the `aggregate.item` mapping and replace
     * `keys.herpField` on the parent found via `keys.herp` = group key.
     * The hash baseline covers the whole (sorted) group, so an unchanged
     * group skips the write and a single child change re-aggregates it.
     */
    private async _syncGroupToHerp(
        groupKey: unknown,
        rows: Array<Record<string, unknown>>,
        opts: SyncRunOptions = {},
    ): Promise<Record<string, unknown> | undefined> {
        const toHerp = this.definition.sync.toHerp;
        const aggregate = toHerp?.aggregate;
        const targetField = toHerp?.keys.herpField;
        // keys.herp is optional at the type level only for createOnly row
        // tables — aggregation always needs the parent lookup key.
        const parentKeyField = toHerp?.keys.herp;
        if (!toHerp || !aggregate || !targetField || !parentKeyField) return undefined;

        const id = String(groupKey);
        // Group baselines share the hash table with row baselines. The ASCII
        // unit separator (\u001F) makes the namespace collision-safe: it
        // cannot occur in a key coming out of a DB column, while a plain
        // "group:" prefix could collide with a real row id that happens to
        // look like one. (NUL would be even stricter but breaks inline SQL
        // string literals; old "group:" baselines are orphaned once — those
        // groups simply re-aggregate on the next run.)
        const syncId = `group\u001F${id}`;
        const sink = opts.report?.scoped(this.name, "toHerp", id);

        const sorted = [...rows];
        if (aggregate.sort) {
            const sortColumn = aggregate.sort;
            sorted.sort((a, b) => compareValues(a[sortColumn], b[sortColumn]));
        }

        try {
            const check = this.hashTableModel
                ? await this.hashTable.inspect(this.hashTableModel, syncId, { source: sorted })
                : undefined;
            if (check && !check.sourceChanged && check.previous?.herp && !opts.skipHashShortcut) {
                this._status.skips = (this._status.skips ?? 0) + 1;
                return undefined;
            }

            const items: Array<Record<string, unknown>> = [];
            for (const row of sorted) {
                try {
                    items.push(await this._mapEntries(aggregate.item, row, sink));
                } catch (e) {
                    if (e instanceof MandatoryFieldMissingError) {
                        // One broken child row must not lose the whole group.
                        sink?.add({
                            kind: "mandatoryMiss",
                            field: e.field,
                            message: `aggregate item skipped: ${e.message}`,
                        });
                        continue;
                    }
                    throw e;
                }
            }

            // Child rows exist but NONE survived its mandatory check: writing
            // `[]` would wipe the parent's existing array because of one bad
            // source batch — record a row error instead, no write. This is
            // distinct from a genuinely EMPTY group (no child rows at all),
            // which legitimately clears the parent array — that is what
            // "replace herpField with the aggregation" means.
            if (sorted.length > 0 && items.length === 0) {
                const err = new Error(
                    `aggregate group ${id}: all ${sorted.length} child rows failed their mandatory check — parent array left untouched`,
                );
                this._recordRowError(id, err);
                return undefined;
            }

            // Parent lookup key: raw source group keys rarely match herp
            // values verbatim (Firebird CHAR columns pad with spaces, numeric
            // keys arrive as numbers) — `keyFnc` or the String().trim()
            // default normalises the key before the lookup.
            const parentKey: unknown = aggregate.keyFnc
                ? await this.valueFns.apply<unknown>(aggregate.keyFnc, groupKey)
                : String(groupKey).trim();

            // Manual-curation guard (`skip.filter`), see _syncRowToHerp.
            if (await this._isSkippedByFilter(toHerp, parentKeyField, parentKey)) {
                this._status.filterSkips = (this._status.filterSkips ?? 0) + 1;
                return undefined;
            }

            const doc = await this._findHerpDoc(parentKeyField, parentKey);
            if (!doc) {
                const err = new Error(
                    `aggregate parent ${parentKeyField}=${String(parentKey)} not found`,
                );
                sink?.add({
                    kind: "parentMiss",
                    field: parentKeyField,
                    value: parentKey,
                    message: err.message,
                });
                this._recordRowError(id, err);
                return undefined;
            }

            // Concat mode (`aggregate.join`): the group collapses into ONE
            // string — each item contributes its `itemField` value, joined in
            // the sorted order. Otherwise the parent field gets the item array.
            let aggregated: unknown = items;
            if (aggregate.join !== undefined) {
                const itemField = aggregate.itemField;
                if (!itemField) {
                    // validateSyncTable enforces the pair; guards hand-built definitions.
                    throw new Error(`SyncTable "${this.name}": aggregate.itemField is required with aggregate.join`);
                }
                aggregated = items
                    .map((item) => _.get(item, itemField))
                    .filter((value) => value !== undefined && value !== null && value !== "")
                    .map(String)
                    .join(aggregate.join);
            }

            const merged = _.cloneDeep(doc.values);
            _.set(merged, targetField, aggregated);
            for (const [path, value] of Object.entries(aggregate.parentValues ?? {})) {
                _.set(merged, path, value);
            }
            this._status.updates = (this._status.updates ?? 0) + 1;
            if (opts.dryRun) return merged;

            // The api's write response is the stored document — the baseline,
            // matching the row-level write path (see _writeHerp).
            const saved = await this._writer.update(doc._hid, merged, this._updateOptions);
            const storedValues = saved?.values ?? merged;
            this._rememberDoc(saved?.values ? saved : { _hid: doc._hid, values: merged });
            if (this.hashTableModel) {
                await this.hashTable.recordSourceSync(this.hashTableModel, syncId, sorted, storedValues);
            }
            return storedValues;
        } catch (groupErr) {
            this._recordRowError(id, groupErr);
            throw groupErr;
        }
    }

    /**
     * Log a per-row error with as much detail as we can extract (axios body,
     * the payload we tried to write, …) and keep a small sample in the status.
     */
    private _recordRowError(id: string, err: unknown, payload?: Record<string, unknown>): void {
        const reason = describeError(err);
        this._status.rowErrors = (this._status.rowErrors ?? 0) + 1;
        const samples = (this._status.rowErrorSamples ??= []);
        if (samples.length < 5) {
            samples.push({ id, reason, payload });
        }
        console.warn(`[${this.name}] row ${id} skipped:`, reason);
        if (payload) {
            console.warn(`  payload:`, safeStringify(payload));
        }
    }

    /**
     * Find the herp document whose `keyField` equals `keyValue`, if any.
     *
     * Always the RAW (unpopulated) representation: references stay hid
     * strings and no populated/server-decorated fields appear. The conflict
     * check hashes these values against baselines that are also recorded from
     * raw state — mixing in populated documents (plain `list`) made every
     * row on a resolve/measure-mapped table read as permanent herp drift.
     */
    /**
     * Bulk runs resolve `sync.toHerp.skip.filter` ONCE: the key values of
     * every herp record matching the filter, paged through the raw list.
     * Undefined when the table has no skip filter (or no herp-side key).
     */
    private async _collectSkipKeys(toHerp: NonNullable<ISyncTable["sync"]["toHerp"]>): Promise<Set<string> | undefined> {
        const keyField = toHerp.keys.herp;
        const filter = toHerp.skip?.filter;
        if (!filter || !keyField) return undefined;
        const keys = new Set<string>();
        await this._forEachRawDoc(keyField, filter, (doc) => {
            const value = doc.values?.[keyField];
            if (value !== undefined && value !== null) keys.add(String(value));
        });
        return keys;
    }

    /**
     * Page through the raw documents of the table's entity, sorted by `sortKey` for stable pages,
     * 500 per page (the api's largest), and hand each one to `visit`. Without a filter that names
     * `deleted`, the api lists the active documents only.
     */
    private async _forEachRawDoc(
        sortKey: string,
        filter: Record<string, unknown> | undefined,
        visit: (doc: HerpContent) => void,
    ): Promise<void> {
        const [bundle, entity] = this.definition.entity.split("__");
        const pageSize = 500;
        for (let skip = 0; ; skip += pageSize) {
            const page = await this.herp.listRaw(bundle, entity, {
                ...(filter ? { filter: JSON.stringify(filter) } : {}),
                limit: pageSize,
                skip,
                sort: JSON.stringify({ [sortKey]: 1 }),
            });
            for (const doc of page.data) visit(doc);
            if (page.data.length < pageSize) return;
        }
    }

    /**
     * Manual-curation guard for one row / group: the prefetched key set
     * during a bulk run, otherwise (single-row CDC sync) one filtered lookup
     * — the filter AND the key condition, so herp decides.
     */
    private async _isSkippedByFilter(
        toHerp: NonNullable<ISyncTable["sync"]["toHerp"]>,
        keyField: string,
        keyValue: unknown,
    ): Promise<boolean> {
        const filter = toHerp.skip?.filter;
        if (!filter || keyValue === undefined || keyValue === null) return false;
        if (this._skipKeys) return this._skipKeys.has(String(keyValue));
        const [bundle, entity] = this.definition.entity.split("__");
        const filterFields = filter.fields;
        const fields = {
            ...(filterFields !== null && typeof filterFields === "object" ? (filterFields as Record<string, unknown>) : {}),
            [keyField]: { $eq: keyValue },
        };
        const matching = await this.herp.listRaw(bundle, entity, {
            filter: JSON.stringify({ ...filter, fields }),
            limit: 1,
        });
        return matching.data.length > 0;
    }

    /**
     * Bulk runs load the whole target entity ONCE (active and soft-deleted
     * documents, keyed by the herp-side sync key) instead of one key lookup
     * per row. Undefined outside bulk runs (single-row CDC syncs ask per
     * row) and for createOnly tables (no key).
     */
    private async _collectDocsByKey(toHerp: NonNullable<ISyncTable["sync"]["toHerp"]>): Promise<Map<string, HerpContent> | undefined> {
        const keyField = toHerp.keys.herp;
        if (!keyField || toHerp.createOnly === true) return undefined;
        const docs = new Map<string, HerpContent>();
        // Active documents first, soft-deleted ones only where no active
        // document carries the key — mirrors _findHerpDoc's precedence.
        for (const filter of [undefined, { fields: { deleted: { $eq: true } } }]) {
            await this._forEachRawDoc(keyField, filter, (doc) => {
                const value = doc.values?.[keyField];
                if (value === undefined || value === null) return;
                const key = String(value);
                if (!docs.has(key)) docs.set(key, doc);
            });
        }
        return docs;
    }

    /** Keep the bulk-run document map current after a write, so later rows / groups see it. */
    /** The client the writes go through: the quiet one during a run without workflow triggers. */
    private get _writer(): IHerpClient {
        return this._quietHerp ?? this.herp;
    }

    /** The options of the table's updates: a side-data table (`keepAuditFields`) keeps the record's audit fields. */
    private get _updateOptions(): IHerpWriteOptions | undefined {
        return this.definition.sync.toHerp?.keepAuditFields === true ? { keepAuditFields: true } : undefined;
    }

    private _rememberDoc(doc: HerpContent | undefined): void {
        const keyField = this.definition.sync.toHerp?.keys.herp;
        if (!this._docsByKey || !doc || !keyField) return;
        const value = doc.values?.[keyField];
        if (value === undefined || value === null) return;
        this._docsByKey.set(String(value), doc);
    }

    private async _findHerpDoc(keyField: string, keyValue: unknown): Promise<HerpContent | undefined> {
        // Bulk run: served from the prefetched map — no request per row.
        if (this._docsByKey && keyField === this.definition.sync.toHerp?.keys.herp) {
            return this._docsByKey.get(String(keyValue));
        }
        const [bundle, entity] = this.definition.entity.split("__");
        const existing = await this.herp.listRaw(bundle, entity, {
            filter: JSON.stringify({ fields: { [keyField]: { $eq: keyValue } } }),
        });
        if (existing.data[0]) return existing.data[0];
        // The api's list default hides soft-deleted documents (deleted != true)
        // unless the caller's filter names `deleted` itself. A soft-deleted
        // record with our key MUST still count as existing — otherwise every
        // later run would CREATE a duplicate instead of updating (and, when the
        // row is back in use, undeleting) the original.
        const softDeleted = await this.herp.listRaw(bundle, entity, {
            filter: JSON.stringify({ fields: { [keyField]: { $eq: keyValue }, deleted: { $eq: true } } }),
        });
        return softDeleted.data[0];
    }

    /**
     * Write values to herp. Existing documents are merged (never destructively
     * overwritten) so values outside the mapping survive.
     */
    private async _writeHerp(
        existing: HerpContent | undefined,
        values: Record<string, unknown>,
        defaultData: Record<string, unknown> | undefined,
        dryRun = false,
    ): Promise<Record<string, unknown>> {
        const [bundle, entity] = this.definition.entity.split("__");
        if (existing) {
            const merged = { ...existing.values, ...values };
            this._status.updates = (this._status.updates ?? 0) + 1;
            if (dryRun) return merged;
            // The api answers the update with the stored document (server-
            // computed fields included) — that is the hash baseline, no re-fetch.
            const saved = await this._writer.update(existing._hid, merged, this._updateOptions);
            const doc = saved?.values ? saved : { _hid: existing._hid, values: merged };
            this._rememberDoc(doc);
            return doc.values;
        }
        this._status.creates = (this._status.creates ?? 0) + 1;
        const payload = { ...(defaultData ?? {}), ...values };
        if (dryRun) return payload;
        const created = await this._writer.create(bundle, entity, payload);
        this._rememberDoc(created);
        return created.values;
    }
}

/** Ascending sort comparator: numeric when both sides are numbers, else string. */
function compareValues(a: unknown, b: unknown): number {
    if (typeof a === "number" && typeof b === "number") return a - b;
    return String(a).localeCompare(String(b));
}

function pickValue(row: Record<string, unknown>, map: IMappingEntry): unknown {
    const columns = [map.column, ...(map.fallbackColumns ?? [])];
    for (const col of columns) {
        if (isPresent(row[col])) return row[col];
    }
    return undefined;
}

/**
 * "Present" means: not undefined, not null, and not the empty string.
 * Many source databases store NULL and `""` interchangeably; treating both
 * as missing lets `defaultData` and the existing herp document take over
 * instead of pushing through an empty value (which hERP rejects with
 * `"value" is not allowed to be empty`).
 *
 * `0` and `false` remain valid values.
 */
function isPresent(v: unknown): boolean {
    return v !== undefined && v !== null && v !== "";
}

/**
 * Turn whatever error we caught into the most useful single-line description.
 * Axios errors carry the actual server message in `response.data`; the default
 * `.message` is just "Request failed with status code 400" which says nothing
 * about what hERP rejected.
 */
export function describeError(err: unknown): string {
    if (err && typeof err === "object") {
        const e = err as {
            response?: { status?: number; data?: unknown };
            code?: string;
            config?: { url?: string };
            message?: unknown;
        };
        const status = e.response?.status;
        const body = e.response?.data;
        if (status) {
            const rendered =
                body === undefined
                    ? ""
                    : typeof body === "string"
                      ? body
                      : safeStringify(body);
            return `HTTP ${status}${rendered ? ` — ${rendered}` : ""}`;
        }
        if (e.code === "ECONNREFUSED" || e.code === "ECONNRESET") {
            return `${e.code} ${e.config?.url ?? ""}`.trim();
        }
        if (typeof e.message === "string") return e.message;
    }
    return String(err);
}

function safeStringify(value: unknown, max = 600): string {
    try {
        const out = JSON.stringify(value);
        return out.length > max ? out.slice(0, max) + `…(${out.length - max} bytes truncated)` : out;
    } catch {
        return String(value);
    }
}
