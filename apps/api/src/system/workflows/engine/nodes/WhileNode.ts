import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { effectiveMaxIterations } from "./loopSupport.js";
import { evaluateConditions, parseConditions } from "./conditions.js";
import { rejectInvalidConditions } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file Node type `workflow/logic/while`: loop container repeating its body while filter
 * conditions match the iteration scope; may be nested into other loop containers.
 */

/**
 * Loop container: repeats its child subgraph while `config.conditions` (a
 * mingo/Mongo-style filter, the same shape the If node uses) matches the
 * JOB CONTEXT ROOT. Conditions re-evaluate before every iteration against
 * the CHILD scope, so context paths like `vars.counter` observe variables
 * the body just wrote and `loop.index` carries the iteration number.
 * Nested in another container, the conditions also see the enclosing
 * loops (`loops.<containerId>.index` / `.item`).
 *
 * ONE child scope spans all iterations: `vars` persist between passes (a
 * counter via a Variables node in the body works), while child node outputs
 * are freshly published per iteration.
 *
 * Trace: the run's inputs carry everything each evaluation looked at, keyed
 * by the 0-based iteration index (the final non-matching evaluation
 * included).
 *
 * Reaching the iteration limit while the condition still matches FAILS the
 * node — a While that never terminates is a bug and must surface loudly, not
 * be capped silently. Suspending nodes inside the body are not supported
 * (subgraph contract).
 */
export class WhileNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.while,
        group: "logic",
        label: "While",
        description: "Repeat the contained nodes while filter conditions match",
        icon: "all_inclusive",
    };

    public override readonly container = true;

    public override readonly configurationSchema = {
        conditions: field("conditions", "unknown", "Conditions", {
            description: "Mongo-style filter over context paths (or {{…}} computed keys), re-evaluated against the loop scope before each iteration",
        }),
        maxIterations: field("maxIterations", "number", "Max iterations", {
            description: "Iteration limit (default 100, capped at 1000); a still-matching condition at the limit fails the node",
            optional: true,
            options: { min: 1, max: 1000 },
        }),
    };

    public override readonly outputSchema = {
        iterations: field("iterations", "number", "Iterations"),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        rejectInvalidConditions(workflow, node, node.config?.conditions);
    }

    public async execute({ node, config, context, subgraph }: INodeExecuteArgs): Promise<INodeOutcome> {
        // UNREADABLE conditions fail the node loudly — a silent match-all
        // would loop straight into the iteration limit.
        const conditions = parseConditions(config.conditions);
        if (conditions === undefined) {
            throw new Error("While node has invalid conditions — expected a Mongo-style filter object (or a JSON string of one)");
        }
        const maxIterations = effectiveMaxIterations(config);

        // ONE scope across all iterations: the vars object is shared, so
        // Variables-node writes persist; loop.index and the child nodes area
        // are fresh per pass. The conditions re-evaluate against exactly this
        // child scope, so they observe what the body wrote.
        const vars: Record<string, unknown> = {};
        const traceInputs: Record<string, unknown> = {};
        let index = 0;
        for (;;) {
            const childContext = context.createChildContext({ containerId: node.id, loop: { index }, vars });
            const { matched, inspected } = evaluateConditions(conditions, childContext);
            traceInputs[String(index)] = inspected;
            if (!matched) { break; }
            if (index >= maxIterations) {
                throw new Error(`While node exceeded the iteration limit of ${maxIterations} — conditions `
                    + `still match; refusing to continue (no silent cap)`);
            }
            await subgraph.runIteration({ containerId: node.id, iteration: index, context: childContext });
            index++;
        }
        return { outputs: { iterations: index }, traceInputs };
    }
}
