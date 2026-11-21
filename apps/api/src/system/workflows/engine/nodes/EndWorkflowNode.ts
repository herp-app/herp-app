import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * Terminal node: ends the WHOLE job right here with an author-chosen status —
 * `success` finishes as done, `cancelled` as cancelled (e.g. wired to a
 * decline button's branch of an Ask-user-input node). The engine's shared
 * terminal path closes the job's open user tasks; cancelled terminations
 * never compensate (same rule as external cancellation). No output branches —
 * nothing runs after this node. Top-level only (save-validated): terminating
 * from inside a loop container would need terminate propagation through the
 * subgraph runner.
 */
export class EndWorkflowNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.end,
        group: "utility",
        label: "End workflow",
        description: "End the job here with a chosen status (success or cancelled)",
        icon: "flag_circle",
    };

    /** Terminal — no outgoing branches, edges cannot leave this node. */
    public override readonly branches: string[] = [];

    public override readonly summary = ["{config.status}"];

    public override readonly configurationSchema = {
        status: field("status", "enumeration", "Status", {
            items: { success: "Success (done)", cancelled: "Cancelled" },
            description: "How the job ends when this node runs",
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        // Top-level only: terminating from inside a loop container would need
        // terminate propagation through the subgraph runner.
        if (!node.parent) { return; }
        throw new Error(`Workflow "${workflow.name}": End node "${node.id}" cannot be placed inside `
            + `container "${node.parent}" — terminating from a loop body is not supported`);
    }

    public async execute({ config, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const terminate = config.status === "cancelled" ? "cancelled" : "done";
        log("info", `Workflow ends here (${terminate})`);
        return { outputs: {}, terminate };
    }
}
