import type { IValues } from "../fields/BaseCollection.js";
import type { IContentChangeInput, VersionAction } from "./buildVersionValues.js";

/**
 * The generic content-change meta carried on a `content:*` EventLog's
 * `payload.data`. EventLog already supports an arbitrary `data` field, so it
 * doubles as the content-change bus — no separate bus needed.
 */
export interface IContentChangeData {
    before?: IValues;
    after?: IValues;
    /** Hid of the user who caused the change. */
    actor?: string;
    /** Tenant of the changed content, when tenant-scoped. */
    tenant?: string;
    /** The write asked for no version (see IContentEvent.skipVersion). */
    skipVersion?: boolean;
    /** Sensitive paths whose value the write changed; the values themselves were removed (emitContentEvent). */
    redactedPaths?: string[];
}

/** A minimal, transport-agnostic view of the EventLog shape we consume. */
interface IContentEventLike {
    action?: string;
    source?: string[];
    payload?: {
        content?: string;
        data?: unknown;
    };
}

const VERSION_ACTIONS: ReadonlySet<string> = new Set(["create", "update", "delete"]);

/**
 * Map a `content:create|update|delete` EventLog into the normalised
 * {@link IContentChangeInput} the Versions module consumes. Returns `null`
 * for events we don't version (unknown action, or no resolvable parent hid)
 * so the caller can simply skip them.
 *
 * Pure — no clock, no I/O — so the mapping is unit-testable in isolation.
 */
export function eventToContentChange(event: IContentEventLike): IContentChangeInput | null {
    const action = event.action;
    if (!action || !VERSION_ACTIONS.has(action)) return null;

    // EventLog source for content is ["content", bundle, entity, hid].
    const source = event.source ?? [];
    const parentHid = event.payload?.content ?? source[3];
    if (!parentHid) return null;

    const data = (event.payload?.data ?? {}) as IContentChangeData;
    // A write that asked for no version leaves no trace in the history.
    if (data.skipVersion === true) return null;

    return {
        action: action as VersionAction,
        parentHid,
        before: data.before,
        after: data.after,
        actor: data.actor,
        tenant: data.tenant,
        ...(Array.isArray(data.redactedPaths) && data.redactedPaths.length > 0 ? { redactedPaths: data.redactedPaths } : {}),
    };
}
