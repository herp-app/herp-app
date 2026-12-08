import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeTypeMeta } from "../NodeType.js";
import { WorkflowTriggerNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file Trigger node type `workflow/trigger/startedByWorkflow`: the workflow runs when another
 * workflow sends the signal this trigger listens to (the node "Start other workflows"). Seeds
 * `context.trigger` with the data the caller hands over, the actor, the tenant, the source and the
 * caller (its workflow, its run and the chain of workflows that led here).
 */

/** The signal a trigger or a "Start other workflows" node names, trimmed; empty without one. */
export function signalOf(node: IWorkflowNode): string {
    const raw = ((node.config ?? {}) as { signal?: unknown }).signal;
    return typeof raw === "string" ? raw.trim() : "";
}

/**
 * Started by the node "Start other workflows" of another workflow that sends the same signal.
 * There is no route for it: only a running workflow can fire it.
 */
export class StartedByWorkflowTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.triggerStartedByWorkflow,
        group: "trigger",
        label: "Started by another workflow",
        description: "Fires when another workflow sends the signal this trigger listens to",
        icon: "call_received",
    };

    public override readonly summary = ["listens to: {config.signal}"];

    public override readonly configurationSchema = {
        signal: field("signal", "string", "Listen to signal name", {
            description: "The workflow starts when another workflow sends this signal with \"Start other workflows\"",
        }),
        order: field("order", "number", "Order", {
            optional: true,
            description: "When several workflows listen to the signal, the lower number starts first; without a number they follow by name",
        }),
    };

    public override readonly outputSchema = {
        data: field("data", "unknown", "Data", { description: "What the calling workflow handed over" }),
        actor: field("actor", "string", "Actor", { description: "The user the calling run acts as" }),
        tenant: field("tenant", "string", "Tenant", { optional: true }),
        source: field("source", "string", "Source", { description: "How the run was started: workflow" }),
        caller: field("caller", "unknown", "Caller", {
            description: "The workflow and the run that sent the signal, and the chain of workflows that led here",
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        const signal = signalOf(node);
        if (signal.length === 0) {
            throw new Error(`Workflow "${workflow.name}": the trigger "${node.id}" needs a signal name to listen to`);
        }
        for (const other of workflow.nodes) {
            if (other.id === node.id) { break; } // a duplicate pair reports at its LATER node
            if (other.nodeType === node.nodeType && signalOf(other) === signal) {
                throw new Error(`Workflow "${workflow.name}": the triggers "${other.id}" and "${node.id}" listen to the same signal "${signal}"`);
            }
        }
    }
}
