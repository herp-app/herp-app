import type { ModelStatic } from "sequelize";
import type {
    IMappingEntry,
    ISyncTable,
    Transformers,
} from "../interfaces/interfaces.js";
import type { HashModel } from "../sync/HashTable.js";
import type { IHerpClient } from "../sync/HerpClient.js";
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
}

export interface AdapterTableOptions {
    /** Per-page row count for bulk sync. Default 200. */
    batchSize?: number;
    /**
     * Conflict resolution policy when both sides changed since the last
     * synced baseline. Default: skip (record + warn, no overwrite).
     */
    onConflict?: "skip" | "preferHerp" | "preferSource";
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
    protected options: Required<AdapterTableOptions>;

    protected _status: ISyncTableStatus;
    private _changeUnsubscribe?: () => void;
    private _pendingChanges: Array<Promise<unknown>> = [];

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
        if (this.adapter.capabilities.changeFeed && this.definition.sync.toHerp) {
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
        };
    }

    // ── core algorithm ───────────────────────────────────────────────────

    /** Map one source-row into a herp-side values object. */
    public async mapRowToHerp(
        row: Record<string, unknown>,
    ): Promise<Record<string, unknown> | undefined> {
        if (!this.definition.sync.toHerp) return undefined;
        const toHerp = this.definition.sync.toHerp;
        const output: Record<string, unknown> = {};

        for (const map of toHerp.mapping) {
            const rawValue = pickValue(row, map);
            const finalValue = await this._applyTransforms(map.transform, rawValue, output, row, "toHerp", !!map.mandatory);
            if (isPresent(finalValue)) _.set(output, map.herp, finalValue);
        }

        // mandatory check
        for (const map of toHerp.mapping.filter((m) => m.mandatory)) {
            if (!_.has(output, map.herp)) {
                throw new Error(`mandatory field "${map.herp}" missing`);
            }
        }
        return output;
    }

    public async mapValuesToTable(
        values: Record<string, unknown>,
    ): Promise<{ fieldObject: Record<string, unknown>; setExpressions: string[]; params: unknown[] } | undefined> {
        if (!this.definition.sync.fromHerp) return undefined;
        const fromHerp = this.definition.sync.fromHerp;

        const fieldObject: Record<string, unknown> = { ...(fromHerp.defaultData ?? {}) };
        const setExpressions: string[] = [];
        const params: unknown[] = [];

        for (const map of fromHerp.mapping) {
            const raw = _.get(values, map.herp);
            const finalValue = await this._applyTransforms(map.transform, raw, fieldObject, values, "toTable", !!map.mandatory);
            if (!isPresent(finalValue)) continue;

            fieldObject[map.column] = finalValue;
            setExpressions.push(`${map.column}=${map.sqlCommand ? map.sqlCommand : "?"}`);
            if (!map.sqlCommand) params.push(finalValue);
        }

        return { fieldObject, setExpressions, params };
    }

    private async _applyTransforms(
        transformers: Array<Transformers> | undefined,
        startValue: unknown,
        accumulator: Record<string, unknown>,
        row: Record<string, unknown>,
        direction: "toHerp" | "toTable",
        mandatory: boolean,
    ): Promise<unknown> {
        let value = startValue;
        if (!transformers || transformers.length === 0) return value;
        const ctx: TransformContext = {
            direction,
            adapter: this.adapter,
            herp: this.herp,
            valueFns: this.valueFns,
            mandatory,
        };
        for (const t of transformers) {
            if (t.direction !== direction && t.direction !== "both") continue;
            value = await transform(t, ctx, value, accumulator, row);
        }
        return value;
    }

    // ── one-by-one sync ──────────────────────────────────────────────────

    public async syncItemToHerp(id: string | number): Promise<Record<string, unknown> | undefined> {
        const toHerp = this.definition.sync.toHerp;
        if (!toHerp) return undefined;

        const row = await this.adapter.getById(toHerp.sources.main.id, id);
        if (!row) return undefined;

        const syncId = String(id);
        const check = this.hashTableModel
            ? await this.hashTable.inspect(this.hashTableModel, syncId, { source: row })
            : undefined;
        if (check && !check.sourceChanged && check.previous?.herp) return undefined;

        if (check?.conflict && this.options.onConflict === "skip") {
            this._status.conflicts = (this._status.conflicts ?? 0) + 1;
            console.warn(`syncItemToHerp(${syncId}): conflict, skipping`);
            return undefined;
        }

        const mapped = await this.mapRowToHerp(row);
        if (!mapped) return undefined;

        const written = await this._upsertHerp(toHerp.keys.herp, mapped, toHerp.defaultData);
        if (written && this.hashTableModel) {
            await this.hashTable.recordSourceSync(this.hashTableModel, syncId, row, written);
        }
        return written;
    }

    public async syncItemToTable(values: Record<string, unknown>): Promise<void> {
        const fromHerp = this.definition.sync.fromHerp;
        if (!fromHerp) return;
        const id = String(_.get(values, fromHerp.keys.herp));
        if (!id) return;

        const check = this.hashTableModel
            ? await this.hashTable.inspect(this.hashTableModel, id, { herp: values })
            : undefined;
        if (check && !check.herpChanged && check.previous?.table) return;

        if (check?.conflict && this.options.onConflict === "skip") {
            this._status.conflicts = (this._status.conflicts ?? 0) + 1;
            console.warn(`syncItemToTable(${id}): conflict, skipping`);
            return;
        }

        const mapped = await this.mapValuesToTable(values);
        if (!mapped) return;

        const exists = await this.adapter.exists(fromHerp.destination.exists, id);
        if (exists) {
            await this.adapter.update(fromHerp.destination.update, mapped.setExpressions, mapped.params, id);
        } else {
            await this.adapter.insert(fromHerp.destination.insert, mapped.fieldObject);
        }

        // refresh source hash so the next iteration sees a settled state.
        if (this.definition.sync.toHerp && this.hashTableModel) {
            const reRow = await this.adapter.getById(this.definition.sync.toHerp.sources.main.id, id);
            if (reRow) {
                await this.hashTable.recordHerpSync(this.hashTableModel, id, values, reRow);
            }
        }
    }

    // ── bulk sync ────────────────────────────────────────────────────────

    public async syncAllToHerpEnqueue(): Promise<ISyncTableStatus> {
        if (this._status.status === "busy") return this._status;
        const toHerp = this.definition.sync.toHerp;
        if (!toHerp) return this._status;

        const numberOfElements = await this.adapter.count(toHerp.sources.main.count);
        this._status = {
            ...this._status,
            numberOfElements,
            processedElements: 0,
            donePercentage: 0,
            status: "idle",
            conflicts: 0,
        };
        return this._status;
    }

    public async syncAllToHerpStart(): Promise<ISyncTableStatus> {
        if (this._status.status === "busy") return this._status;
        const toHerp = this.definition.sync.toHerp;
        if (!toHerp) return this._status;

        const numberOfElements = await this.adapter.count(toHerp.sources.main.count);
        this._status = {
            ...this._status,
            numberOfElements,
            processedElements: 0,
            donePercentage: 0,
            status: "busy",
            syncStart: new Date(),
            conflicts: 0,
        };

        const batch = this.options.batchSize;
        let skip = 0;
        let rowNr = 0;

        try {
            while (true) {
                const rows = await this.adapter.pageAll(toHerp.sources.main.all, skip, batch);
                if (!rows || rows.length === 0) break;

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
                    let mapped: Record<string, unknown> | undefined;
                    try {
                        const check = this.hashTableModel
                            ? await this.hashTable.inspect(this.hashTableModel, id, { source: row })
                            : undefined;
                        if (check && !check.sourceChanged && check.previous?.herp) continue;
                        if (check?.conflict && this.options.onConflict === "skip") {
                            this._status.conflicts = (this._status.conflicts ?? 0) + 1;
                            continue;
                        }

                        mapped = await this.mapRowToHerp(row);
                        if (!mapped) continue;
                        const written = await this._upsertHerp(toHerp.keys.herp, mapped, toHerp.defaultData);
                        if (written && this.hashTableModel) {
                            await this.hashTable.recordSourceSync(this.hashTableModel, id, row, written);
                        }
                    } catch (rowErr) {
                        this._recordRowError(id, rowErr, mapped);
                    }
                }

                if (rows.length < batch) break;
                skip += batch;
            }

            this._status.status = "done";
            this._status.syncEnd = new Date();
            this._status.duration = this._status.syncStart
                ? Math.round(
                      ((this._status.syncEnd.getTime() - this._status.syncStart.getTime()) / 60000) *
                          10,
                  ) / 10
                : 0;
        } catch (e: any) {
            this._status.status = "error";
            this._status.error = e?.message ?? String(e);
            this._status.syncEnd = new Date();
        }
        return this._status;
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
     * Upsert a herp document keyed on `keyField`. Existing rows are merged
     * (never destructively overwritten) so values outside the mapping survive.
     */
    private async _upsertHerp(
        keyField: string,
        values: Record<string, unknown>,
        defaultData: Record<string, unknown> | undefined,
    ): Promise<Record<string, unknown> | undefined> {
        const [bundle, entity] = this.definition.entity.split("__");
        const keyValue = values[keyField];
        if (keyValue === undefined || keyValue === null) return undefined;

        const existing = await this.herp.list(bundle, entity, {
            filter: JSON.stringify({ fields: { [keyField]: { $eq: keyValue } } }),
        });

        if (existing.data.length > 0) {
            const doc = existing.data[0];
            const merged = { ...doc.values, ...values };
            await this.herp.update(doc._hid, merged);
            return merged;
        }
        const created = await this.herp.create(bundle, entity, {
            ...(defaultData ?? {}),
            ...values,
        });
        return created.values;
    }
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
        const e = err as any;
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
