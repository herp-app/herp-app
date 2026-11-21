import type { IValues } from "../fields/BaseCollection.js";
import { computeFieldChanges } from "./computeFieldChanges.js";
import type { IFieldChange, VersionAction } from "herp-types";

/** @file Pure transform from a content change into the values of a light-history Version record. */

// VersionAction is shared with the frontend — defined in herp-types.
// Re-exported so existing in-module imports keep working.
export type { VersionAction };

/**
 * Normalised content-change input for the Versions module. Derived from an
 * EventLog `content:create|update|delete` event (its `payload.data` carries
 * the generic `before`/`after`/`actor` meta). Kept adapter- and
 * transport-agnostic so the same transform works regardless of how the
 * change was observed.
 */
export interface IContentChangeInput {
    action: VersionAction;
    /** Hid of the changed content document (the timeline parent). */
    parentHid: string;
    /** Full values before the change (absent on create). */
    before?: IValues;
    /** Full values after the change (absent on a hard delete). */
    after?: IValues;
    /** Hid of the user who caused the change. */
    actor?: string;
    /** Tenant of the changed content, when tenant-scoped. */
    tenant?: string;
    /** Sensitive paths whose value changed; recorded as redacted entries, never with a value. */
    redactedPaths?: string[];
}

/**
 * The values written into a `system__versions` light-history record. `changes`
 * is a JSON string of {@link IFieldChange}[] — heterogeneous before/after
 * values don't map cleanly onto a single storage column, and the field is
 * never queried into, only rendered. `actor`/timestamp reuse the standard
 * content audit fields (createdBy / createdAt).
 */
export interface IVersionValues extends IValues {
    parent: string;
    action: VersionAction;
    changes: string;
    createdBy?: string;
    updatedBy?: string;
    createdAt: Date;
    updatedAt: Date;
    tenant?: string;
}

/**
 * Compute the {@link IFieldChange}[] a version should carry for a given
 * action. Only `update` carries a field-level diff. `create` and `delete` are
 * milestones. The action itself is the information, and the timeline shows
 * them as a plain 'created' or 'deleted' entry.
 */
export function changesForAction(input: IContentChangeInput): IFieldChange[] {
    if (input.action !== "update") { return []; }
    return computeFieldChanges(input.before, input.after, { redactedPaths: input.redactedPaths });
}

/**
 * Pure transform: a normalised content-change into the values of a
 * light-history Version record. `now` is injected (not read from the clock)
 * so the transform stays pure and testable.
 */
export function buildVersionValues(input: IContentChangeInput, now: Date): IVersionValues {
    const values: IVersionValues = {
        parent: input.parentHid,
        action: input.action,
        changes: JSON.stringify(changesForAction(input)),
        createdAt: now,
        updatedAt: now,
    };
    if (input.actor !== undefined) {
        values.createdBy = input.actor;
        values.updatedBy = input.actor;
    }
    if (input.tenant !== undefined) {
        values.tenant = input.tenant;
    }
    return values;
}
