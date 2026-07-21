import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { evaluateConditions, parseConditions } from "./conditions.js";

interface ISwitchCase {
    /** Branch name edges attach to. */
    branch: string;
    /** Mingo filter over context paths / `{{…}}` computed keys, evaluated
     *  against the job context root (tolerantly read via parseConditions:
     *  object, JSON string or IFilter wrapper). */
    conditions: Record<string, unknown>;
}

/**
 * Multi-way branch: cases are evaluated in order against the JOB CONTEXT
 * ROOT (field keys = context paths or `{{…}}` computed expressions); the
 * first matching case wins, else "default". The union of everything all
 * evaluated cases looked at lands as the run's trace inputs. Case branches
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

    public async execute({ config, context }: INodeExecuteArgs): Promise<INodeOutcome> {
        const cases = (config.cases ?? []) as ISwitchCase[];
        // Union of everything every EVALUATED case looked at — identical keys
        // observe the same context, so a plain merge is lossless.
        const inspected: Record<string, unknown> = {};
        for (const switchCase of cases) {
            if (!switchCase?.branch) continue;
            // UNREADABLE case conditions fail the node loudly — a silent
            // match-all would hijack every job onto this case's branch.
            const conditions = parseConditions(switchCase.conditions);
            if (conditions === undefined) {
                throw new Error(`Switch node case "${switchCase.branch}" has invalid conditions — `
                    + "expected a Mongo-style filter object (or a JSON string of one)");
            }
            const result = evaluateConditions(conditions, context);
            Object.assign(inspected, result.inspected);
            if (result.matched) {
                return { outputs: { branch: switchCase.branch }, branch: switchCase.branch, traceInputs: inspected };
            }
        }
        return { outputs: { branch: "default" }, branch: "default", traceInputs: inspected };
    }
}
