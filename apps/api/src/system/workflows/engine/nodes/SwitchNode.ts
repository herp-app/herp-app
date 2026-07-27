import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { DEFAULT_BRANCH, WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { evaluateConditions, parseConditions } from "./conditions.js";
import { rejectInvalidConditions } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES, workflowSwitchCases } from "herp-types";

/**
 * Multi-way branch: cases are evaluated in order against the JOB CONTEXT
 * ROOT (field keys = context paths or `{{…}}` computed expressions); the
 * first matching case wins, else "default". The union of everything all
 * evaluated cases looked at lands as the run's trace inputs. Case branches
 * are declared in `config.cases` so the designer can offer the handles.
 */
export class SwitchNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.switch,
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

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        for (const switchCase of workflowSwitchCases(node.config?.cases)) {
            rejectInvalidConditions(workflow, node, switchCase.conditions, `conditions in case "${switchCase.branch}"`);
        }
    }

    public async execute({ config, context }: INodeExecuteArgs): Promise<INodeOutcome> {
        // Shared case reading (herp-types): entries without a branch drop —
        // identical to the designer's handle derivation and the save gate.
        const cases = workflowSwitchCases(config.cases);
        // Union of everything every EVALUATED case looked at — identical keys
        // observe the same context, so a plain merge is lossless.
        const inspected: Record<string, unknown> = {};
        for (const switchCase of cases) {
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
        return { outputs: { branch: DEFAULT_BRANCH }, branch: DEFAULT_BRANCH, traceInputs: inspected };
    }
}
