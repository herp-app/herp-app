/**
 * @file Shared contracts of the counters behind `{{index(name;length)}}`: the yml definition
 * (`<bundle>/counters/<name>.counter.yml`, configuration, with the feature it belongs to when it has
 * one), the stored state (`_herp_counters`, database) and the shapes the counter admin api returns,
 * with the scoped counters (`<name>:<value>…`) listed under their base name.
 */

/** The period after which a counter starts again at 1. Weeks are ISO weeks (Monday start). */
export type CounterPeriod = "day" | "week" | "month" | "year";

/**
 * What a counter numbers. `serial` values are identifiers (order numbers, SKUs) and are never
 * renumbered; `weight` values only order records (kanban) and may be compacted.
 */
export type CounterKind = "serial" | "weight";

export const COUNTER_PERIODS: ReadonlyArray<CounterPeriod> = ["day", "week", "month", "year"];
export const COUNTER_KINDS: ReadonlyArray<CounterKind> = ["serial", "weight"];

/**
 * A counter definition as authored in yml. Only counters with settings need one; every other
 * counter is created by its first draw. Names are global, because `{{index(name)}}` carries no
 * bundle.
 */
export interface ICounterDefinition {
    _hid: string;
    type: "counter";
    bundle: string;
    /** The hid of the feature the definition belongs to. Without it the definition is part of the core of its bundle. */
    feature?: string;
    name: string;
    label?: string;
    /** Starts again at 1 when this period changes; omitted = never resets. */
    period?: CounterPeriod;
    /** First value of a counter that does not exist yet; never lowers an existing one. */
    start?: number;
    /** Defaults to `serial`. */
    kind?: CounterKind;
}

/** The stored state of a counter (`_herp_counters`, one document per counter name). */
export interface ICounterState {
    _id: string;
    /** The last value handed out. */
    value: number;
    /** The period the value counts in (e.g. "2026-W44"); absent for counters without a period. */
    periodKey?: string | null;
    updatedAt: Date;
}

/** A counter as `GET /api/system/counters` lists it: its state joined with its definition. */
export interface ICounterInfo {
    name: string;
    /** The last value handed out; 0 for a defined counter that never drew a number. */
    value: number;
    periodKey?: string | null;
    /** ISO date of the last change; absent when the counter has no state yet. */
    updatedAt?: string;
    kind: CounterKind;
    period?: CounterPeriod;
    start?: number;
    label?: string;
    /** The hid of the yml definition; absent for counters without one. */
    definitionHid?: string;
    /**
     * The scoped counters of this base name (`{{index(name;length;scope:…)}}` draws from
     * `<name>:<value>…`), sorted by name. They take this counter's definition. Absent when there is none.
     */
    scopes?: Array<ICounterInfo>;
}

/** `PUT /api/system/counters/:name` — sets the last handed-out value. */
export interface ICounterUpdate {
    value: number;
}

/** One collection a weight compaction renumbered. */
export interface ICounterCompactionTarget {
    collection: string;
    /** Dot path of the weight field inside the documents. */
    path: string;
    records: number;
}

/** What `POST /api/system/counters/:name/compact` reports. */
export interface ICounterCompactionResult {
    name: string;
    before: number;
    after: number;
    targets: Array<ICounterCompactionTarget>;
}
