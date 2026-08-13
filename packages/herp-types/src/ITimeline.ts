import type { HerpId, IValues, IEntity, IDisplay, IMenu } from "./types.js";

/**
 * A configured plug-in source on a timeline: any user-defined entity whose
 * records reference the timeline's parent. `parentReferenceField` is the field
 * on the source pointing back to the parent; `datetimeField` is what the entry
 * sorts by; `display` is how an entry of this type renders.
 */
export interface ITimelineSource {
    entity: IEntity;
    parentReferenceField: string;
    datetimeField: string;
    display?: IDisplay;
    label?: string;
    icon?: string;
    /** Optional cap on how many records this source contributes to the feed. */
    limit?: number;
    /** Optional per-source filter (JSON-serialised IFilter), AND-ed with the
     *  parent link so a source can restrict which of its records appear. */
    filter?: string;
    /** When true, a consecutive run of entries from this source (no other source
     *  between them) collapses into a "N more" group once it reaches the
     *  threshold. Client-side presentation only. */
    collapsible?: boolean;
    /** Per-source overrides for the collapse behaviour; each falls back to the
     *  timeline-level default (then the built-in 4 / 1 / 1). */
    collapseThreshold?: number;
    collapseVisibleBefore?: number;
    collapseVisibleAfter?: number;
}

/**
 * Which sources flow into a timeline. `versions` / `comments` are the built-in
 * sources (on by default-ish, explicit here); `plugins` are configured
 * user-entity sources.
 */
export interface ITimelineSources {
    versions?: boolean;
    comments?: boolean;
    plugins?: ITimelineSource[];
}

/**
 * Timeline configuration document (`*.timeline.yml`). Placed into a form/display
 * slot by hid (like LayoutEmbedded). Reference fields are the populated form
 * here; the API overrides them to hids.
 */
export interface ITimeline extends IValues {
    _hid: HerpId;
    type: "timeline";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    /** The content type this timeline serves. */
    target: IEntity;
    sources: ITimelineSources;
    /** Menu actions rendered above the comment input (e.g. "Create E-Mail"). */
    actions?: IMenu[];
    /** Entries per page in the feed; the client pages older with a cursor.
     *  Defaults to 50 when unset. */
    pageSize?: number;
    /** Min length of a same-source consecutive run before it collapses into a
     *  "N more" group (only sources with `collapsible` participate). Default 4. */
    collapseThreshold?: number;
    /** How many entries at the start (oldest side) of a collapsing run stay
     *  visible. Default 1. */
    collapseVisibleBefore?: number;
    /** How many entries at the end (newest side) of a collapsing run stay
     *  visible. Default 1. */
    collapseVisibleAfter?: number;
}

/**
 * A normalised entry in an aggregated timeline feed. `source` identifies the
 * origin ("version" | "comment" | a plug-in entity hid); `data` is that
 * source's raw payload; `ts` is the ISO timestamp used for ordering.
 */
export interface ITimelineEntry {
    source: string;
    hid: string;
    ts: string;
    data: IValues;
}

/**
 * One page of a timeline feed. `nextBefore` is the ISO timestamp cursor to pass
 * back as `before` to load the next (older) page; `hasMore` tells the client
 * whether to offer a "load older" affordance.
 */
export interface ITimelinePage {
    entries: ITimelineEntry[];
    nextBefore?: string;
    hasMore: boolean;
}
