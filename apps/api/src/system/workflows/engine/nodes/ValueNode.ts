import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";

/** Publishes its resolved inputs verbatim as outputs — constants and
 *  computed values downstream nodes read via `nodes.<id>`. */
export class ValueNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/utility/value",
        group: "utility",
        label: "Value",
        description: "Publish fixed or computed values to the context",
        icon: "data_object",
    };

    public override readonly freeformInputs = true;

    public async execute({ inputs }: INodeExecuteArgs): Promise<INodeOutcome> {
        return { outputs: { ...inputs } };
    }
}
