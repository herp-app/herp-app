import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { effectiveMaxIterations } from "./loopSupport.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file Node type `workflow/logic/forEach`: loop container running its body once per item, with
 * a fresh iteration scope per pass and an optional per-pass `collect`; may be nested into other
 * loop containers.
 */

/**
 * Loop container: runs its child subgraph (the nodes with `parent === <id>`)
 * once per item of the `items` array. Every iteration gets a FRESH child
 * scope — `{{context(loop:item)}}` / `{{context(loop:index)}}`, an empty
 * child `nodes` area and OWN empty `vars` (writes stay local; the parent's
 * trigger/nodes/vars/workflow/currentUser stay readable through the overlay).
 * Nested in another container, the parent is the enclosing iteration scope:
 * its node outputs stay readable and the enclosing loops stay addressable
 * via `{{context(loops:<containerId>/item)}}`; `loop:` is always this loop.
 * The outputs (`iterations`, `results`) publish into the scope the
 * container itself runs in — the job context at top level, the enclosing
 * iteration scope when nested.
 *
 * `config.collect` — an expression template resolved per iteration against
 * the child scope — gathers `results[]`. It lives in config on purpose: as an
 * input it would be resolved ONCE against the parent scope before execution
 * and could never see the loop scope.
 *
 * More items than the iteration limit fail the node loudly (no silent cap);
 * suspending nodes inside the body are not supported (subgraph contract).
 */
export class ForEachNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.forEach,
        group: "logic",
        label: "For each",
        description: "Run the contained nodes once per item of an array",
        icon: "repeat",
    };

    public override readonly container = true;

    public override readonly configurationSchema = {
        collect: field("collect", "string", "Collect", {
            description: "Expression resolved per iteration against the loop scope; gathered into results[]",
            optional: true,
        }),
        maxIterations: field("maxIterations", "number", "Max iterations", {
            description: "Iteration limit (default 100, capped at 1000); more items fail the node",
            optional: true,
            options: { min: 1, max: 1000 },
        }),
    };

    public override readonly inputSchema = {
        // Typed as `multiple` (unknown items) so the designer's pill picker
        // only offers LIST fields for this input — the compatibility gate
        // matches on the target field type. The `expressions` config makes
        // the designer form START in dynamic (pill) mode: an items array is
        // practically always a context binding, never typed in statically.
        items: field("items", "multiple", "Items", {
            description: "The array to iterate (expressions allowed)",
            items: field("item", "unknown", "Item", { optional: true }),
            expressions: { mode: "store", allowed: ["context"] },
        }),
    };

    public override readonly outputSchema = {
        iterations: field("iterations", "number", "Iterations"),
        results: field("results", "unknown", "Collected results"),
    };

    public async execute({ node, config, inputs, context, subgraph }: INodeExecuteArgs): Promise<INodeOutcome> {
        const items = inputs.items;
        if (!Array.isArray(items)) {
            throw new Error("ForEach node requires an array `items` input");
        }
        const maxIterations = effectiveMaxIterations(config);
        if (items.length > maxIterations) {
            throw new Error(`ForEach node received ${items.length} items — exceeding the iteration limit `
                + `of ${maxIterations}; refusing to run (no silent cap)`);
        }
        const collect = typeof config.collect === "string" && config.collect.length > 0
            ? config.collect
            : undefined;

        const results: unknown[] = [];
        for (let index = 0; index < items.length; index++) {
            const childContext = context.createChildContext({ containerId: node.id, loop: { item: items[index], index } });
            await subgraph.runIteration({ containerId: node.id, iteration: index, context: childContext });
            if (collect !== undefined) {
                results.push(childContext.resolveValue(collect));
            }
        }
        return { outputs: { iterations: items.length, results } };
    }
}
