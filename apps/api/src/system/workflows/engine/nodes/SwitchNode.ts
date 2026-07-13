import { Query } from "mingo";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { parseConditions } from "./conditions.js";

interface ISwitchCase {
    /** Branch name edges attach to. */
    branch: string;
    /** Mingo filter evaluated against the resolved inputs (tolerantly read
     *  via parseConditions: object, JSON string or IFilter wrapper). */
    conditions: Record<string, unknown>;
}

/**
 * Multi-way branch: the first case whose conditions match the resolved
 * inputs wins; releases that case's branch, else "default". Case branches
 * are declared in `config.cases` so the designer can offer the handles.
 */
export class SwitchNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/logic/switch",
        group: "logic",
        label: "Switch",
        description: "Continue on the first matching case branch",
        icon: "call_split",
    };

    public override readonly freeformInputs = true;

    // The designer derives the branch handles from config.cases + "default".
    public override readonly configurationSchema = {
        cases: field("cases", "multiple", "Cases", {
            items: field("case", "document", "Case", {
                fields: {
                    branch: field("branch", "string", "Branch"),
                    conditions: field("conditions", "unknown", "Conditions"),
                },
            }),
        }),
    };

    public override readonly outputSchema = {
        branch: field("branch", "string", "Taken branch"),
    };

    public async execute({ config, inputs }: INodeExecuteArgs): Promise<INodeOutcome> {
        const cases = (config.cases ?? []) as ISwitchCase[];
        for (const switchCase of cases) {
            if (!switchCase?.branch) continue;
            // UNREADABLE case conditions fail the node loudly — a silent
            // match-all would hijack every job onto this case's branch.
            const conditions = parseConditions(switchCase.conditions);
            if (conditions === undefined) {
                throw new Error(`Switch node case "${switchCase.branch}" has invalid conditions — `
                    + "expected a Mongo-style filter object (or a JSON string of one)");
            }
            if (new Query(conditions).test(inputs)) {
                return { outputs: { branch: switchCase.branch }, branch: switchCase.branch };
            }
        }
        return { outputs: { branch: "default" }, branch: "default" };
    }
}
