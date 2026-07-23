import type { INodeTypeMeta } from "../NodeType.js";
import { WorkflowTriggerNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";

/**
 * Fired explicitly via POST /api/workflows/:id/trigger (buttons, scans, the
 * later mobile app). The request payload becomes `context.trigger.data`.
 */
export class ManualTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/trigger/manual",
        group: "trigger",
        label: "Manual trigger",
        description: "Fires when the workflow is started explicitly (button, scan, API call)",
        icon: "play_arrow",
    };

    public override readonly summary = ["key: {config.key}"];

    public override readonly configurationSchema = {
        key: field("key", "string", "Key", {
            optional: true,
            description: "Distinguishes several manual triggers — pass it as `trigger` when starting via REST",
        }),
    };

    public override readonly outputSchema = {
        data: field("data", "unknown", "Payload", { description: "The request payload passed to the trigger" }),
        actor: field("actor", "string", "Actor"),
        tenant: field("tenant", "string", "Tenant", { optional: true }),
    };
}
