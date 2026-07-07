import type { INodeTypeMeta } from "../NodeType.js";
import { WorkflowTriggerNodeType } from "../NodeType.js";

export interface IContentEventTriggerConfig {
    /** Entity name the trigger listens to (e.g. "orders"). */
    entity?: string;
    /** Bundle name; absent = any bundle. */
    bundle?: string;
    /** Content actions that fire the trigger; absent = all three. */
    actions?: Array<"create" | "update" | "delete">;
    /** Actor hids whose changes never fire (loop protection, e.g. the
     *  workflow's own runAs user). */
    excludeActors?: string[];
}

/** The content-change occurrence a trigger match produces; becomes
 *  `context.trigger` of the job. */
export interface IContentEventOccurrence extends Record<string, unknown> {
    action: string;
    bundle: string;
    entity: string;
    contentHid: string;
    content?: Record<string, unknown>;
    before?: Record<string, unknown>;
    actor?: string;
}

/**
 * Fires on content create/update/delete, fed by the EventLog content-change
 * bus. Matching is evaluated by the trigger service; the occurrence seeds the
 * job's trigger context.
 */
export class ContentEventTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/trigger/contentEvent",
        group: "trigger",
        label: "Content changed",
        description: "Fires when content of an entity is created, updated or deleted",
        icon: "bolt",
    };

    public matches(config: IContentEventTriggerConfig, occurrence: IContentEventOccurrence): boolean {
        if (config.entity && config.entity !== occurrence.entity) return false;
        if (config.bundle && config.bundle !== occurrence.bundle) return false;
        if (config.actions && config.actions.length > 0
            && !config.actions.includes(occurrence.action as "create" | "update" | "delete")) return false;
        if (config.excludeActors && occurrence.actor
            && config.excludeActors.includes(occurrence.actor)) return false;
        return true;
    }
}
