import { hidType } from "herp-types";
import EventLogService from "./EventLogService.js";
import SchemaService from "../schemas/SchemaService.js";
import { changedSensitivePaths, stripSensitive } from "../utils/sensitiveValues.js";
import { currentJobCause } from "../utils/jobCause.js";
import type { IValues } from "../fields/BaseCollection.js";
import type SchemaBase from "../schemas/SchemaBase.js";

/**
 * @file The one emitter of the content bus: the change event of a content write, without the values
 * of sensitive fields, carrying what its consumers read (versions, workflow triggers, sockets,
 * search), including the write's requests to record no version or start no workflow, and the
 * workflow job that made the write (its cause, see jobCause.ts).
 */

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
    /**
     * The write asked to start no workflow: a bulk import (the integrator's night sync) whose
     * derived values are rebuilt afterwards on purpose. Only the workflow triggers read it —
     * versions, sockets and search see the change as always.
     */
    skipWorkflowTriggering?: boolean;
}

/**
 * Emit the generic content-change event for a content write — THE one payload
 * shape of the content bus. `payload.data` carries the before/after/actor/
 * tenant meta consumed by the Versions module, ContentEventTrigger workflows
 * and the `/events` websocket namespace.
 *
 * No credential rides the bus: the values of fields flagged `sensitive` (a
 * password hash, an api-key secret, a refresh-token digest) are removed from
 * before and after, populated documents included. So that the history can
 * still say that a credential changed, `payload.data.redactedPaths` lists the
 * record's own sensitive paths whose value the write changed — names only,
 * never a value; the key is absent when there are none.
 *
 * A write made while a workflow job runs carries that job and its priority as
 * `payload.data.cause`: the workflows it triggers run in the background when
 * the job does.
 *
 * Every write path that bypasses ContentResolver (system-layer writes like
 * comments or vocabulary terms) must emit through this helper so its writes
 * look exactly like resolver-side ones on the bus.
 */
export function emitContentEvent(event: IContentEvent): void {
    const schema = schemaOfContent(event.hid);
    const redactedPaths = changedSensitivePaths(schema, event.before, event.after);
    const before = event.before !== undefined ? stripSensitive(schema, event.before) : undefined;
    const after = stripSensitive(schema, event.after);
    const cause = currentJobCause();

    EventLogService.getInstance().emit({
        source: ["content", event.bundle, event.entity, event.hid],
        action: event.action,
        name: `content:${event.action}`,
        payload: {
            content: event.hid,
            data: {
                ...(before !== undefined ? { before } : {}),
                after,
                actor: event.actor,
                tenant: event.tenant,
                ...(event.skipVersion ? { skipVersion: true } : {}),
                ...(event.skipWorkflowTriggering ? { skipWorkflowTriggering: true } : {}),
                ...(redactedPaths.length > 0 ? { redactedPaths } : {}),
                ...(cause ? { cause: { job: cause.job, background: cause.background } } : {}),
            },
        },
    });
}

/**
 * The schema of a content record, from the type prefix of its hid (a hid without an id part is taken
 * as the type name itself); undefined when unknown.
 */
function schemaOfContent(hid: string): SchemaBase | undefined {
    const type = hidType(hid) || hid;
    if (!type) {
        return undefined;
    }
    try {
        return SchemaService.getInstance().getSchemaGeneric(type);
    } catch {
        return undefined;
    }
}
