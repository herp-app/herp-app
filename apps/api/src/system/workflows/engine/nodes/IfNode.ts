import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { evaluateConditions, parseConditions } from "./conditions.js";
import { rejectInvalidConditions } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * Branches on filter conditions. `config.conditions` is a mingo/Mongo-style
 * filter (the same shape views/layout conditions use) evaluated against the
 * JOB CONTEXT ROOT: field keys are context paths (`trigger.content.amount`,
 * `nodes.<id>.total`, `vars.counter`, `workflow.name`, `loop.index`,
 * `currentUser.…`) or `{{…}}` computed expressions. Everything the decision
 * looked at lands as the run's trace inputs. Releases the `true` or `false`
 * branch; the node never fails on a non-match.
 */
export class IfNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.if,
        group: "logic",
        label: "If",
        description: "Continue on the true or false branch depending on filter conditions",
        icon: "alt_route",
    };

    public override readonly branches = ["true", "false"];

    public override readonly configurationSchema = {
        conditions: field("conditions", "unknown", "Conditions", {
            description: "Mongo-style filter over context paths (or {{…}} computed keys), evaluated against the job context",
        }),
    };

    public override readonly outputSchema = {
        result: field("result", "boolean", "Result"),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        rejectInvalidConditions(workflow, node, node.config?.conditions);
    }

    public async execute({ config, context }: INodeExecuteArgs): Promise<INodeOutcome> {
        // Tolerant read: plain object, JSON string, or IFilter wrapper.
        // UNREADABLE conditions fail the node loudly — silently degrading to
        // a match-all filter would take the true branch on broken configs.
        const conditions = parseConditions(config.conditions);
        if (conditions === undefined) {
            throw new Error("If node has invalid conditions — expected a Mongo-style filter object (or a JSON string of one)");
        }
        const { matched, inspected } = evaluateConditions(conditions, context);
        return { outputs: { result: matched }, branch: matched ? "true" : "false", traceInputs: inspected };
    }
}
