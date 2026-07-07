import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";

/** Writes its resolved inputs into the mutable `vars.*` area — the only way
 *  workflow state is mutated (node outputs are immutable, plan decision #2). */
export class VariablesNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/utility/variables",
        group: "utility",
        label: "Variables",
        description: "Set variables in the workflow context (vars.*)",
        icon: "tune",
    };

    public override readonly freeformInputs = true;

    public async execute({ inputs, context }: INodeExecuteArgs): Promise<INodeOutcome> {
        for (const [name, value] of Object.entries(inputs)) {
            context.setVar(name, value);
        }
        return { outputs: { ...inputs } };
    }
}
