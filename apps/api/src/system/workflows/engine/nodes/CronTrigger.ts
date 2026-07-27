import type { INodeTypeMeta } from "../NodeType.js";
import { WorkflowTriggerNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

export interface ICronTriggerConfig {
    /** Cron expression, e.g. "0 3 * * *" (daily at 03:00). */
    schedule?: string;
}

/** The occurrence a schedule tick produces; becomes `context.trigger`. */
export interface ICronTriggerOccurrence extends Record<string, unknown> {
    scheduledAt: string;
    schedule: string;
}

/**
 * Fires on a cron schedule. WorkflowTriggerService.syncScheduledTriggers()
 * registers one CronService job per trigger node; the tick fires the trigger
 * without an actor, so the workflow needs a runAs identity to produce jobs.
 */
export class CronTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.triggerCron,
        group: "trigger",
        label: "Schedule",
        description: "Fires on a cron schedule (requires the workflow to run as a fixed user)",
        icon: "schedule",
    };

    /** Cron occurrences have no actor — job creation is skipped without a
     *  runAs identity. */
    public override readonly requires = ["workflow.runAs"];

    public override readonly summary = ["{config.schedule}"];

    public override readonly configurationSchema = {
        schedule: field("schedule", "string", "Schedule", {
            description: "Cron expression, e.g. \"0 3 * * *\" (daily at 03:00)",
        }),
    };

    public override readonly outputSchema = {
        scheduledAt: field("scheduledAt", "string", "Scheduled at", { description: "ISO timestamp of the tick" }),
        schedule: field("schedule", "string", "Schedule"),
    };
}
