import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeTypeMeta } from "../NodeType.js";
import { WorkflowTriggerNodeType } from "../NodeType.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { rejectInvalidConditions, validateEntityBinding } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file The scheduled-query trigger: on a cron schedule, one job per record that matches the
 * configured conditions, guarded against refiring an unchanged record; the job runs in the
 * record's tenant.
 */

export const SCHEDULED_QUERY_DEFAULT_LIMIT = 100;

export interface IScheduledQueryTriggerConfig {
    /** Cron expression, e.g. "0 7 * * *". */
    schedule?: string;
    /** Bundle name (e.g. "his"). */
    bundle?: string;
    /** Entity name (e.g. "offers"). */
    entity?: string;
    /** Mingo/Mongo filter conditions the records must match. Values may
     *  contain {{...}} expressions (e.g. `{"$lt": "{{date(now-7d)}}"}`),
     *  resolved against the system context + the runAs user at every tick. */
    conditions?: Record<string, unknown>;
    /** Max jobs created per tick (all matches are still scanned); default 100. */
    limit?: number;
}

/** One occurrence per matching record; becomes `context.trigger`. */
export interface IScheduledQueryOccurrence extends Record<string, unknown> {
    content: Record<string, unknown>;
    contentHid: string;
    bundle: string;
    entity: string;
    scheduledAt: string;
    /** The matching record's tenant — the tenant the job runs in. */
    tenant?: string;
}

/**
 * Fires per matching content record on a cron schedule ("remind me about
 * every offer older than a week"). The query runs with the workflow's runAs
 * identity through the Provider layer (permission-correct), so a runAs user
 * is mandatory. A per-record refire guard (workflow__triggerState) fires each
 * record at most once per record state — again only after the record changed.
 */
export class ScheduledQueryTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.triggerScheduledQuery,
        group: "trigger",
        label: "Scheduled query",
        description: "Fires per content record matching a query on a cron schedule (requires runAs)",
        icon: "manage_search",
    };

    /** Like the plain cron trigger the tick has no actor, and the query
     *  itself additionally needs the read identity (Provider layer). */
    public override readonly requires = ["workflow.runAs"];

    public override readonly summary = ["{config.schedule}", "{config.bundle}/{config.entity}"];

    public override readonly configurationSchema = {
        schedule: field("schedule", "string", "Schedule", {
            description: "Cron expression, e.g. \"0 7 * * *\"",
        }),
        bundle: bundleBindingField(),
        entity: entityBindingField(),
        // fieldType `filter` renders the entity filter builder in the designer
        // (the web injects `filterSchema` from the bundle/entity config binding
        // at render time). The stored value stays the plain mingo condition
        // map this trigger parses today (parseConditions also accepts JSON
        // strings and IFilter wrappers).
        conditions: field("conditions", "filter", "Conditions", {
            description: "Filter conditions the records must match (mingo/Mongo syntax); "
                + "values may contain {{...}} expressions, e.g. {\"updatedAt\": {\"$lt\": \"{{date(now-7d)}}\"}}",
            optional: true,
        }),
        limit: field("limit", "number", "Limit", {
            description: `Max jobs created per tick (all matches are scanned); default ${SCHEDULED_QUERY_DEFAULT_LIMIT}`,
            optional: true,
            options: { min: 1 },
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        rejectInvalidConditions(workflow, node, node.config?.conditions);
        validateEntityBinding(workflow, node);
    }

    public override readonly outputSchema = {
        content: field("content", "unknown", "Content", { description: "The matching record" }),
        contentHid: field("contentHid", "string", "Content hid"),
        bundle: field("bundle", "string", "Bundle"),
        entity: field("entity", "string", "Entity"),
        scheduledAt: field("scheduledAt", "string", "Scheduled at", { description: "ISO timestamp of the tick" }),
        tenant: field("tenant", "string", "Tenant", { optional: true, description: "The matching record's tenant" }),
    };
}
