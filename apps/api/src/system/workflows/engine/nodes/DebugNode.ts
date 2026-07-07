import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";

/** Logs its resolved inputs to the job log and republishes them as outputs. */
export class DebugNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/utility/debug",
        group: "utility",
        label: "Debug",
        description: "Log the resolved inputs to the job log",
        icon: "bug_report",
    };

    public override readonly freeformInputs = true;

    public async execute({ inputs, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        log("info", JSON.stringify(inputs));
        return { outputs: { ...inputs } };
    }
}
