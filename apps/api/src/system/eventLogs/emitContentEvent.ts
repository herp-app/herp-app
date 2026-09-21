import EventLogService from "./EventLogService.js";
import type { IValues } from "../fields/BaseCollection.js";

/** The three generic content-change actions the content bus knows. */
export type ContentEventAction = "create" | "update" | "delete";

export interface IContentEvent {
    action: ContentEventAction;
    /** Bundle NAME (not hid) — it becomes a source segment. */
    bundle: string;
    /** Entity name — it becomes a source segment. */
    entity: string;
    /** Hid of the written content record. */
    hid: string;
    /** The values before the write — omitted on create. */
    before?: IValues;
    /** The values after the write. */
    after: IValues;
    /** Hid of the acting user, when one acted. */
    actor?: string;
    /** Tenant of the content, when tenant-scoped. */
    tenant?: string;
    /**
     * The write asked for no version: bookkeeping a workflow writes back (texts it keeps, totals
     * it restates) is not an edit anyone wants in the record's history. Only the Versions
     * module reads it — triggers, sockets and search see the change as always.
     */
    skipVersion?: boolean;
}

/**
 * Emit the generic content-change event for a content write — THE one payload
 * shape of the content bus. `payload.data` carries the before/after/actor/
 * tenant meta consumed by the Versions module, ContentEventTrigger workflows
 * and the `/events` websocket namespace.
 *
 * Every write path that bypasses ContentResolver (system-layer writes like
 * comments or vocabulary terms) must emit through this helper so its writes
 * look exactly like resolver-side ones on the bus.
 */
export function emitContentEvent(event: IContentEvent): void {
    EventLogService.getInstance().emit({
        source: ["content", event.bundle, event.entity, event.hid],
        action: event.action,
        name: `content:${event.action}`,
        payload: {
            content: event.hid,
            data: {
                ...(event.before !== undefined ? { before: event.before } : {}),
                after: event.after,
                actor: event.actor,
                tenant: event.tenant,
                ...(event.skipVersion ? { skipVersion: true } : {}),
            },
        },
    });
}
