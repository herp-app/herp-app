import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeTypeMeta } from "../NodeType.js";
import { WorkflowTriggerNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { validateKeyedTrigger } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file Trigger node type `workflow/trigger/manual`: an explicit start via REST (buttons, API
 * calls); seeds `context.trigger` with data, actor, tenant and source.
 */

/**
 * Fired explicitly via POST /api/workflows/:id/trigger (buttons, scans, the
 * later mobile app). The request payload becomes `context.trigger.data`.
 */
export class ManualTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.triggerManual,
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
        source: field("source", "string", "Source", {
            description: "How the run was started: manual (an explicit REST or API start)",
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateKeyedTrigger(workflow, node, "manual trigger");
    }
}
