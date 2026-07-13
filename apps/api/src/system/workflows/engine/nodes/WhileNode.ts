import { Query } from "mingo";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { effectiveMaxIterations } from "./loopSupport.js";
import { parseConditions } from "./conditions.js";

/**
 * Loop container: repeats its child subgraph while `config.conditions` (a
 * mingo/Mongo-style filter, the same shape the If node uses) matches the
 * node's inputs. The RAW inputs are re-resolved before every iteration
 * against the CHILD scope, so conditions observe variables the body just
 * wrote (the engine's pre-resolved inputs only ever saw the parent scope).
 *
 * ONE child scope spans all iterations: `vars` persist between passes (a
 * counter via a Variables node in the body works), while child node outputs
 * are freshly published per iteration; `{{context(loop:index)}}` carries the
 * iteration number.
 *
 * Reaching the iteration limit while the condition still matches FAILS the
 * node — a While that never terminates is a bug and must surface loudly, not
 * be capped silently. Suspending nodes inside the body are not supported
 * (subgraph contract).
 */
export class WhileNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/logic/while",
        group: "logic",
        label: "While",
        description: "Repeat the contained nodes while filter conditions match",
        icon: "all_inclusive",
    };

    public override readonly freeformInputs = true;

    public override readonly container = true;

    public override readonly configurationSchema = {
        conditions: field("conditions", "unknown", "Conditions", {
            description: "Mongo-style filter evaluated against the re-resolved inputs before each iteration",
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

    public async execute({ node, config, context, subgraph }: INodeExecuteArgs): Promise<INodeOutcome> {
        // UNREADABLE conditions fail the node loudly — a silent match-all
        // would loop straight into the iteration limit.
        const conditions = parseConditions(config.conditions);
        if (conditions === undefined) {
            throw new Error("While node has invalid conditions — expected a Mongo-style filter object (or a JSON string of one)");
        }
        const maxIterations = effectiveMaxIterations(config);
        // The conditions never change between iterations — only the inputs
        // are re-resolved; build the query once.
        const query = new Query(conditions);

        // ONE scope across all iterations: the vars object is shared, so
        // Variables-node writes persist; loop.index and the child nodes area
        // are fresh per pass.
        const vars: Record<string, unknown> = {};
        let index = 0;
        for (;;) {
            const childContext = context.createChildContext({ loop: { index }, vars });
            const resolvedInputs = childContext.resolveInputs(node.inputs as Record<string, unknown> | undefined);
            if (!query.test(resolvedInputs)) break;
            if (index >= maxIterations) {
                throw new Error(`While node exceeded the iteration limit of ${maxIterations} — conditions `
                    + `still match; refusing to continue (no silent cap)`);
            }
            await subgraph.runIteration({ containerId: node.id, iteration: index, context: childContext });
            index++;
        }
        return { outputs: { iterations: index } };
    }
}
