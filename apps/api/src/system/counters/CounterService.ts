import type { CounterKind, CounterPeriod, ICounterCompactionResult, ICounterDefinition, ICounterInfo, ICounterState } from "herp-types";
import { COUNTER_KINDS, COUNTER_PERIODS } from "herp-types";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import { periodKeyOf } from "./periodKey.js";
import { COUNTER_SCOPE_SEPARATOR, counterBaseName, scopedCounterName } from "./counterScope.js";

/**
 * @file The counters behind `{{index(name;length)}}`: values live in `_herp_counters` (state,
 * travels with every dump), settings in `<bundle>/counters/<name>.counter.yml` (configuration).
 * Every draw is one atomic `findOneAndUpdate`, so any number of API instances can draw from the
 * same counter without handing out a value twice. A scoped counter (`<name>:<value>…`, drawn by
 * `{{index(name;length;scope:…)}}`) is a counter of its own that takes the definition of its base
 * name; the admin list shows it under that name and the pill picker offers only the base name.
 */

/** System collection holding one document per counter (`_id` = counter name). */
export const COUNTER_COLLECTION = "_herp_counters";

/** One value handed out by `next` — what `release` needs to give it back. */
export interface ICounterDraw {
    name: string;
    value: number;
    periodKey: string | null;
}

/**
 * The counter api a `databaseScript` receives as `helpers.counters` (runDatabaseScript), so data
 * migrations never import core code by path.
 */
export interface ICounterScriptApi {
    /** Draws the next value. */
    next(name: string): Promise<number>;
    /** The last handed-out value; 0 for a counter that never drew one. */
    peek(name: string): Promise<number>;
    /** Sets the last handed-out value (the next draw returns value + 1). */
    set(name: string, value: number): Promise<void>;
    /** Raises the last handed-out value to at least `value`; never lowers it. */
    raise(name: string, value: number): Promise<number>;
    /** Renumbers a weight counter's records densely from 1 (`kind: weight` only). */
    compact(name: string): Promise<ICounterCompactionResult>;
    /** The name of the counter a scoped index draws from for these scope values (`productSku:10:00`). */
    scopedName(base: string, values: ReadonlyArray<string>): string;
    /** Sets the base counter and every scoped counter of it to 0; returns how many it set. */
    resetScope(base: string): Promise<number>;
}

/**
 * Owns `_herp_counters`. Counter names are global (`{{index(name)}}` carries no bundle); a counter
 * exists as soon as something draws from it, a yml definition is only needed for settings.
 *
 * Definitions are read from the configuration snapshot on every call instead of being cached, so
 * a configuration reload or a hand-edited yml takes effect without a hook — and a draw before the
 * configurations are loaded (boot migrations) simply sees no definition, which never resets a
 * period (see `next`).
 */
class CounterService {
    private static instance: CounterService;
    /** Counter names known to exist (state or definition) — feeds the `_indexes` context sync. */
    private _names = new Set<string>();
    /** Duplicate definition names already reported, so the log is written once per name. */
    private _reportedDuplicates = new Set<string>();

    public static getInstance(): CounterService {
        if (!CounterService.instance) {
            CounterService.instance = new CounterService();
        }
        return CounterService.instance;
    }

    private constructor() {}

    private _collection() {
        return MongoAdapter.getInstance().getNativeDb().collection<ICounterState>(COUNTER_COLLECTION);
    }

    /** Fills the name cache from the stored counters. Called at boot right after the database connects. */
    public async init(): Promise<void> {
        const stored = await this._collection().find({}, { projection: { _id: 1 } }).toArray();
        this._names = new Set(stored.map((counter) => counter._id));
    }

    /**
     * The counter names known to this process (stored or drawn since boot, plus the yml
     * definitions loaded at the time of the last async call) — synchronous, for the `_indexes`
     * context the pill picker lists. A scoped counter shows as its base name, so a counter per
     * product does not flood the picker.
     */
    public getNames(): Array<string> {
        return [...new Set([...this._names].map(counterBaseName))].sort();
    }

    /**
     * The name of every counter with state — drawn, set or imported, with or without a definition.
     * One query over the whole collection: its documents carry no tenant (counters are global), so
     * these are the names of every tenant. A definition that never drew a number holds none. A
     * scoped counter puts its base name in use too: a definition of that name would govern it.
     */
    public async namesInUse(): Promise<Set<string>> {
        const stored = await this._collection().find({}, { projection: { _id: 1 } }).toArray();
        return new Set(stored.flatMap((counter) => [counter._id, counterBaseName(counter._id)]));
    }

    /** All valid counter definitions by name. Invalid or duplicate ones are logged and skipped. */
    public async getDefinitions(): Promise<Map<string, ICounterDefinition>> {
        const configurations = await ConfigurationService.getInstance().getConfigurationsByType("counter");
        const definitions = new Map<string, ICounterDefinition>();
        for (const configuration of configurations) {
            const definition = this._toDefinition(configuration);
            if (!definition) { continue; }
            if (definitions.has(definition.name)) {
                this._reportDuplicate(definition.name);
                continue;
            }
            definitions.set(definition.name, definition);
            this._names.add(definition.name);
        }
        return definitions;
    }

    /** The definition of one counter, if it has one; a scoped counter takes the one of its base name. */
    public async getDefinition(name: string): Promise<ICounterDefinition | undefined> {
        const definitions = await this.getDefinitions();
        return definitions.get(name) ?? definitions.get(counterBaseName(name));
    }

    /**
     * Draws the next value of a counter, creating it on first use.
     *
     * One update pipeline, evaluated atomically by Mongo: every expression of a `$set` stage sees
     * the document as it was before the update, so `$periodKey` is the stored key.
     * - A stored key that differs from the current period's key starts the counter again at 1.
     * - No stored key (a new counter, one imported without a period, or one that got its period
     *   just now) adopts the current period and keeps counting — never a reset that could hand out
     *   a number of the running period a second time.
     * - No current key (no period, or no definition loaded yet) leaves the stored key untouched.
     */
    public async next(name: string, now: Date = new Date()): Promise<ICounterDraw> {
        const definition = await this.getDefinition(name);
        const key = periodKeyOf(definition?.period, now);
        const storedKey = { $ifNull: ["$periodKey", null] };
        const counted = { $add: [{ $ifNull: ["$value", (definition?.start ?? 1) - 1] }, 1] };
        const value = key === null
            ? counted
            : { $cond: [{ $and: [{ $ne: [storedKey, null] }, { $ne: [storedKey, { $literal: key }] }] }, 1, counted] };
        const result = await this._collection().findOneAndUpdate(
            { _id: name },
            [{ $set: {
                value,
                periodKey: key === null ? "$periodKey" : { $literal: key },
                updatedAt: "$$NOW",
            } }],
            { upsert: true, returnDocument: "after", includeResultMetadata: false },
        );
        if (!result) {
            throw new Error(`Counter "${name}" returned no document after drawing`);
        }
        this._names.add(name);
        return { name, value: result.value, periodKey: result.periodKey ?? null };
    }

    /**
     * Gives a drawn value back when the write it was drawn for failed. Compare-and-swap: only
     * succeeds while that value is still the counter's last one in the same period, i.e. nobody
     * drew in between. Otherwise the gap stays, and it is logged so it can be explained.
     *
     * @returns true when the value was given back
     */
    public async release(draw: ICounterDraw): Promise<boolean> {
        const filter: Record<string, unknown> = { _id: draw.name, value: draw.value };
        if (draw.periodKey !== null) {
            filter.periodKey = draw.periodKey;
        }
        const result = await this._collection().updateOne(filter, { $inc: { value: -1 }, $set: { updatedAt: new Date() } });
        if (result.modifiedCount === 1) {
            return true;
        }
        SystemLogMessageService.getInstance().log({
            message: `Counter "${draw.name}": value ${draw.value} was drawn for a write that failed and could not be given back (later values were drawn meanwhile) — the number stays unused.`,
            variant: "info",
            source: "server",
            category: "data",
        });
        return false;
    }

    /** The last handed-out value; 0 for a counter that never drew one. */
    public async peek(name: string): Promise<number> {
        const state = await this._collection().findOne({ _id: name });
        return state?.value ?? 0;
    }

    /**
     * Sets the last handed-out value, so the next draw returns `value + 1`. For a counter with a
     * period the value counts in the current period.
     */
    public async set(name: string, value: number, now: Date = new Date()): Promise<ICounterState> {
        if (!Number.isInteger(value) || value < 0) {
            throw new Error(`Counter "${name}": value must be a whole number ≥ 0, got ${value}`);
        }
        const definition = await this.getDefinition(name);
        const key = periodKeyOf(definition?.period, now);
        const update: Record<string, unknown> = { value, updatedAt: new Date() };
        if (key !== null) {
            update.periodKey = key;
        }
        const result = await this._collection().findOneAndUpdate(
            { _id: name },
            { $set: update },
            { upsert: true, returnDocument: "after", includeResultMetadata: false },
        );
        this._names.add(name);
        if (!result) {
            throw new Error(`Counter "${name}" returned no document after setting it`);
        }
        return result;
    }

    /** Raises the last handed-out value to at least `value`; never lowers it. */
    public async raise(name: string, value: number): Promise<number> {
        const result = await this._collection().findOneAndUpdate(
            { _id: name },
            { $max: { value }, $set: { updatedAt: new Date() } },
            { upsert: true, returnDocument: "after", includeResultMetadata: false },
        );
        this._names.add(name);
        return result?.value ?? value;
    }

    /**
     * Every counter with state or a definition, state joined with its definition, sorted by name.
     * A scoped counter is listed in `scopes` of its base name, with the base name's definition; a
     * base name that only has scoped counters is listed for them with the value 0.
     */
    public async list(): Promise<Array<ICounterInfo>> {
        const definitions = await this.getDefinitions();
        const states = await this._collection().find({}).toArray();
        const byName = new Map(states.map((state) => [state._id, state]));
        const info = (name: string, definition: ICounterDefinition | undefined): ICounterInfo => {
            const state = byName.get(name);
            return {
                name,
                value: state?.value ?? 0,
                periodKey: state?.periodKey ?? null,
                updatedAt: state?.updatedAt ? new Date(state.updatedAt).toISOString() : undefined,
                kind: definition?.kind ?? "serial",
                period: definition?.period,
                start: definition?.start,
                label: definition?.label,
                definitionHid: definition?._hid,
            };
        };
        const scopesByBase = new Map<string, Array<string>>();
        for (const name of byName.keys()) {
            const base = counterBaseName(name);
            if (base !== name) { scopesByBase.set(base, [...(scopesByBase.get(base) ?? []), name]); }
        }
        const names = new Set([...byName.keys(), ...definitions.keys()].map(counterBaseName));
        return [...names].sort().map((name) => {
            const definition = definitions.get(name);
            const scopes = scopesByBase.get(name)?.sort().map((scoped) => info(scoped, definition));
            return { ...info(name, definition), ...(scopes ? { scopes } : {}) };
        });
    }

    /** One counter as `list` shows it, found by its own name — a scoped counter too. */
    public async info(name: string): Promise<ICounterInfo | undefined> {
        const base = (await this.list()).find((counter) => counter.name === counterBaseName(name));
        return base?.name === name ? base : base?.scopes?.find((scoped) => scoped.name === name);
    }

    /**
     * Sets the counter `base` and every scoped counter of it (`base:…`) to 0, so each draws 1 next
     * — for a full renumbering. A counter of another name that only starts the same stays.
     *
     * @returns how many counters it set
     */
    public async resetScope(base: string): Promise<number> {
        if (base.length === 0 || base.includes(COUNTER_SCOPE_SEPARATOR)) {
            throw new Error(`Counter "${base}": a scope is reset through its base name`);
        }
        const prefix = `${base}${COUNTER_SCOPE_SEPARATOR}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const result = await this._collection().updateMany(
            { $or: [{ _id: base }, { _id: { $regex: `^${prefix}` } }] },
            { $set: { value: 0, updatedAt: new Date() } },
        );
        return result.modifiedCount;
    }

    /**
     * Renumbers every record holding a weight drawn from this counter densely from 1, in its
     * current order, and sets the counter to the highest stored weight (counterCompaction.ts).
     * Only for `kind: weight`; identifiers are never renumbered.
     */
    public async compact(name: string): Promise<ICounterCompactionResult> {
        // Imported lazily: the compaction walks the content schemas, whose modules import this one.
        const { compactWeightCounter } = await import("./counterCompaction.js");
        return compactWeightCounter(name);
    }

    /** The api handed to data migrations (`helpers.counters`). */
    public scriptApi(): ICounterScriptApi {
        return {
            next: async (name) => (await this.next(name)).value,
            peek: (name) => this.peek(name),
            set: async (name, value) => { await this.set(name, value); },
            raise: (name, value) => this.raise(name, value),
            compact: (name) => this.compact(name),
            scopedName: (base, values) => scopedCounterName(base, values),
            resetScope: (base) => this.resetScope(base),
        };
    }

    /** Validates one `counter` configuration; logs and drops what is not a usable definition. */
    private _toDefinition(configuration: Record<string, unknown>): ICounterDefinition | undefined {
        const name = configuration.name;
        const problems: Array<string> = [];
        if (typeof name !== "string" || name.length === 0) { problems.push("a name is required"); }
        if (typeof name === "string" && name.includes(COUNTER_SCOPE_SEPARATOR)) {
            problems.push(`the name may not contain "${COUNTER_SCOPE_SEPARATOR}", which separates the values of a scoped counter`);
        }
        if (configuration.period !== undefined && !COUNTER_PERIODS.includes(configuration.period as CounterPeriod)) {
            problems.push(`period must be one of ${COUNTER_PERIODS.join(", ")}`);
        }
        if (configuration.kind !== undefined && !COUNTER_KINDS.includes(configuration.kind as CounterKind)) {
            problems.push(`kind must be one of ${COUNTER_KINDS.join(", ")}`);
        }
        if (configuration.start !== undefined && (!Number.isInteger(configuration.start) || (configuration.start as number) < 1)) {
            problems.push("start must be a whole number ≥ 1");
        }
        if (problems.length > 0) {
            this._reportInvalid(String(name ?? configuration._hid ?? "?"), problems);
            return undefined;
        }
        return configuration as unknown as ICounterDefinition;
    }

    private _reportDuplicate(name: string): void {
        if (this._reportedDuplicates.has(name)) { return; }
        this._reportedDuplicates.add(name);
        SystemLogMessageService.getInstance().log({
            message: `Counter "${name}" is defined more than once (counter names are global) — only the first definition is used.`,
            variant: "error",
            source: "server",
            category: "administration",
        });
    }

    private _reportInvalid(name: string, problems: Array<string>): void {
        const key = `invalid:${name}:${problems.join("|")}`;
        if (this._reportedDuplicates.has(key)) { return; }
        this._reportedDuplicates.add(key);
        SystemLogMessageService.getInstance().log({
            message: `Counter definition "${name}" is ignored: ${problems.join("; ")}.`,
            variant: "error",
            source: "server",
            category: "administration",
        });
    }
}

export default CounterService;
