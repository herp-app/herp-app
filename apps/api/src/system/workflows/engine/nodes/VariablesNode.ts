import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/** @file The Variables workflow node: writes its inputs into the job's `vars` area. */

/** Writes its resolved inputs into the mutable `vars.*` area — the only way
 *  workflow state is mutated (node outputs are immutable). */
export class VariablesNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.variables,
        group: "utility",
        label: "Variables",
        description: "Sets workflow variables — read them anywhere via vars.<name>",
        icon: "tune",
    };

    /** The keys this node sets — the canvas chip answers "which variables". */
    public override readonly summary = ["{inputKeys}"];

    public override readonly freeformInputs = true;

    public async execute({ inputs, context }: INodeExecuteArgs): Promise<INodeOutcome> {
        for (const [name, value] of Object.entries(inputs)) {
            context.setVar(name, value);
        }
        return { outputs: { ...inputs } };
    }
}
