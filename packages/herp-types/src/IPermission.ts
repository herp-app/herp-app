import type { FieldPosition, IValues } from "./general.js";

export interface IPermission extends IValues {
    label: string;
    type: "allow" | "disallow";
    schema: string;
    fields?: Array<FieldPosition>;
    filter?: string;
    actions: Array<string>;
}

/**
 * What the viewer may do with one loaded record, as a single-record read of the content API
 * reports it (`_can`): update and delete it, and — when they may update it — which of its fields
 * they may read but not change (a role's field-level update deny; on their own user record,
 * everything but the profile fields). The server judges this by the same rules it judges a write
 * by, against the record's current state, so a form can gate its actions and fields up front.
 * `readOnlyFields` holds dotted paths; it is absent when no field is read-only and when the viewer
 * may not update the record at all.
 */
export interface IRecordCapabilities {
    update: boolean;
    delete: boolean;
    readOnlyFields?: string[];
}

/**
 * The key of a create response that reveals generated values this one time, such as the secret of
 * a new api key: it lists the names of the fields whose values the response carries. Every later
 * read of the record leaves those values out.
 */
export const REVEAL_ONCE_KEY = "_revealOnce";

/** The marker a create response carries when it reveals generated values (see `REVEAL_ONCE_KEY`). */
export interface IRevealOnce {
    [REVEAL_ONCE_KEY]?: string[];
}
