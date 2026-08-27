import type { ModelStatic } from "sequelize";
import type {
    IMappingEntry,
    ISyncTable,
    ISyncTableAggregate,
    ISyncTableToHerp,
    Transformers,
} from "../interfaces/interfaces.js";
import type { HashModel } from "../sync/HashTable.js";
import type { HerpContent, IHerpClient } from "../sync/HerpClient.js";
import type RunReport from "../sync/RunReport.js";
import type { IReportSink } from "../sync/RunReport.js";
import type { ValueFunctions } from "../transformers/valueFnc.js";
import _ from "lodash";
import Adapter from "../adapter/Adapter.js";
import HashTable from "../sync/HashTable.js";
import transform, { type TransformContext } from "../transformers/index.js";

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
    protected options: Required<AdapterTableOptions>;

    protected _status: ISyncTableStatus;
    private _changeUnsubscribe?: () => void;
    private _pendingChanges: Array<Promise<unknown>> = [];
    private _installFailed = false;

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
            this._changeUnsubscribe = this.adapter.onChange(this.tableName, (ev) => {
                const p = this.syncItemToHerp(ev.id).catch((e) =>
                    console.error(`syncItemToHerp(${ev.id}) failed`, e),
                );
                this._pendingChanges.push(p);
                p.finally(() => {
                    const i = this._pendingChanges.indexOf(p);
                    if (i >= 0) this._pendingChanges.splice(i, 1);
                });
            });
        }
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
            if (isPresent(finalValue)) _.set(output, map.herp, finalValue);
        }

        // mandatory check
        for (const map of mapping.filter((m) => m.mandatory)) {
            if (!_.has(output, map.herp)) {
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
            herp: this.herp,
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

        return this._syncRowToHerp(String(id), row, opts);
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
        if (check && !check.herpChanged && check.previous?.table) {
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
     * Change-check + conflict-resolve + write for one source row.
     * Shared by {@link syncItemToHerp} and the bulk sync loop.
     * Row-level failures are recorded in the status and re-thrown.
     */
    private async _syncRowToHerp(
        id: string,
        row: Record<string, unknown>,
        opts: SyncRunOptions = {},
        flags: { bypassConflictCheck?: boolean } = {},
    ): Promise<Record<string, unknown> | undefined> {
        const toHerp = this.definition.sync.toHerp;
        if (!toHerp) return undefined;
        const sink = opts.report?.scoped(this.name, "toHerp", id);

        let mapped: Record<string, unknown> | undefined;
        try {
            const check = this.hashTableModel
                ? await this.hashTable.inspect(this.hashTableModel, id, { source: row })
                : undefined;
            if (check && !check.sourceChanged && check.previous?.herp) {
                this._status.skips = (this._status.skips ?? 0) + 1;
                return undefined;
            }

            mapped = await this.mapRowToHerp(row, sink);
            if (!mapped) return undefined;

            const keyValue = mapped[toHerp.keys.herp];
            if (keyValue === undefined || keyValue === null) return undefined;

            // Two-sided conflict check: only meaningful once a baseline from a
            // previous successful sync exists — first-time syncs cannot conflict.
            // `bypassConflictCheck` is set when _resolveConflict already decided
            // the source wins and calls back in to perform the write.
            let doc: HerpContent | undefined;
            if (!flags.bypassConflictCheck && this.hashTableModel && check?.previous?.tableBase && check.previous.herpBase) {
                doc = await this._findHerpDoc(toHerp.keys.herp, keyValue);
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

            if (!doc) doc = await this._findHerpDoc(toHerp.keys.herp, keyValue);
            const written = await this._writeHerp(doc, mapped, toHerp.defaultData, opts.dryRun);
            if (this.hashTableModel && !opts.dryRun) {
                // Baseline from the RAW representation the conflict check reads
                // later (re-fetch): the write result is a local merge without
                // server-computed fields (e.g. measure baseAmount), so hashing
                // it would make every later comparison look like herp drift.
                const rawAfter = await this._findHerpDoc(toHerp.keys.herp, keyValue);
                await this.hashTable.recordSourceSync(this.hashTableModel, id, row, rawAfter?.values ?? written);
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

        try {
            if (toHerp.aggregate) {
                await this._syncAggregatedBulk(toHerp, toHerp.aggregate, opts);
            } else {
                await this._syncRowsBulk(toHerp, opts);
            }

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
        }
        return this._status;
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

    /** The classic row-by-row bulk loop (non-aggregated tables). */
    private async _syncRowsBulk(toHerp: ISyncTableToHerp, opts: SyncRunOptions): Promise<void> {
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
                try {
                    await this._syncRowToHerp(id, row, opts);
                } catch {
                    // row error already recorded by _syncRowToHerp;
                    // the bulk sync continues with the next row.
                }
            }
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
        if (!toHerp || !aggregate || !targetField) return undefined;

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
            if (check && !check.sourceChanged && check.previous?.herp) {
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

            const doc = await this._findHerpDoc(toHerp.keys.herp, parentKey);
            if (!doc) {
                const err = new Error(
                    `aggregate parent ${toHerp.keys.herp}=${String(parentKey)} not found`,
                );
                sink?.add({
                    kind: "parentMiss",
                    field: toHerp.keys.herp,
                    value: parentKey,
                    message: err.message,
                });
                this._recordRowError(id, err);
                return undefined;
            }

            const merged = _.cloneDeep(doc.values);
            _.set(merged, targetField, items);
            this._status.updates = (this._status.updates ?? 0) + 1;
            if (opts.dryRun) return merged;

            await this.herp.update(doc._hid, merged);
            if (this.hashTableModel) {
                // Baseline from the RAW representation (re-fetch), matching
                // the row-level write path — see _syncRowToHerp.
                const rawAfter = await this._findHerpDoc(toHerp.keys.herp, parentKey);
                await this.hashTable.recordSourceSync(this.hashTableModel, syncId, sorted, rawAfter?.values ?? merged);
            }
            return merged;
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
    private async _findHerpDoc(keyField: string, keyValue: unknown): Promise<HerpContent | undefined> {
        const [bundle, entity] = this.definition.entity.split("__");
        const existing = await this.herp.listRaw(bundle, entity, {
            filter: JSON.stringify({ fields: { [keyField]: { $eq: keyValue } } }),
        });
        return existing.data[0];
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
            if (!dryRun) await this.herp.update(existing._hid, merged);
            return merged;
        }
        this._status.creates = (this._status.creates ?? 0) + 1;
        const payload = { ...(defaultData ?? {}), ...values };
        if (dryRun) return payload;
        const created = await this.herp.create(bundle, entity, payload);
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
