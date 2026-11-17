import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeTypeMeta } from "../NodeType.js";
import { WorkflowTriggerNodeType } from "../NodeType.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { validateEntityBinding } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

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
 * bus. Matching is evaluated by the trigger app; the occurrence seeds the
 * job's trigger context.
 */
export class ContentEventTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.triggerContentEvent,
        group: "trigger",
        label: "Content changed",
        description: "Fires when content of an entity is created, updated or deleted",
        icon: "bolt",
    };

    public override readonly summary = ["{config.bundle}/{config.entity}"];

    public override readonly configurationSchema = {
        bundle: bundleBindingField({ description: "Bundle name; absent = any bundle", optional: true }),
        entity: entityBindingField({ description: "Entity name the trigger listens to" }),
        actions: field("actions", "multiple", "Actions", {
            description: "Content actions that fire the trigger; absent = all",
            optional: true,
            items: field("action", "enumeration", "Action", { items: { create: "Create", update: "Update", delete: "Delete" } }),
        }),
        excludeActors: field("excludeActors", "multiple", "Exclude actors", {
            description: "User hids whose changes never fire (loop protection)",
            optional: true,
            items: field("actor", "string", "User hid"),
        }),
    };

    public override readonly outputSchema = {
        action: field("action", "string", "Action"),
        bundle: field("bundle", "string", "Bundle"),
        entity: field("entity", "string", "Entity"),
        contentHid: field("contentHid", "string", "Content hid"),
        content: field("content", "unknown", "Content (after)", { optional: true }),
        before: field("before", "unknown", "Content (before)", { optional: true }),
        actor: field("actor", "string", "Actor", { optional: true }),
        tenant: field("tenant", "string", "Tenant", { optional: true }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateEntityBinding(workflow, node);
    }

    public matches(config: IContentEventTriggerConfig, occurrence: IContentEventOccurrence): boolean {
        if (config.entity && config.entity !== occurrence.entity) { return false; }
        if (config.bundle && config.bundle !== occurrence.bundle) { return false; }
        if (config.actions && config.actions.length > 0
            && !config.actions.includes(occurrence.action as "create" | "update" | "delete")) { return false; }
        if (config.excludeActors && occurrence.actor
            && config.excludeActors.includes(occurrence.actor)) { return false; }
        return true;
    }
}
