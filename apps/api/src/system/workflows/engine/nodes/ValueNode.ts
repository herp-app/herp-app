import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/** Publishes its resolved inputs verbatim as outputs — constants and
 *  computed values downstream nodes read via `nodes.<id>`. */
export class ValueNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.value,
        group: "utility",
        label: "Value",
        description: "Publishes fixed or computed values — downstream nodes read them via nodes.<id>.<key>",
        icon: "data_object",
    };

    /** The keys this node sets — the canvas chip answers "which variables". */
    public override readonly summary = ["{inputKeys}"];

    public override readonly freeformInputs = true;

    public async execute({ inputs }: INodeExecuteArgs): Promise<INodeOutcome> {
        return { outputs: { ...inputs } };
    }
}
