import { Query } from "mingo";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { parseConditions } from "./conditions.js";

/**
 * Branches on filter conditions. `config.conditions` is a mingo/Mongo-style
 * filter (the same shape views/layout conditions use) evaluated against the
 * node's resolved inputs — typically `{ value: "{{context(...)}}" }` plus a
 * condition like `{ value: { $gt: 10 } }`. Releases the `true` or `false`
 * branch; the node never fails on a non-match.
 */
export class IfNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/logic/if",
        group: "logic",
        label: "If",
        description: "Continue on the true or false branch depending on filter conditions",
        icon: "alt_route",
    };

    public override readonly branches = ["true", "false"];

    public override readonly freeformInputs = true;

    public override readonly configurationSchema = {
        conditions: field("conditions", "unknown", "Conditions", {
            description: "Mongo-style filter evaluated against the resolved inputs",
        }),
    };

    public override readonly outputSchema = {
        result: field("result", "boolean", "Result"),
    };

    public async execute({ config, inputs }: INodeExecuteArgs): Promise<INodeOutcome> {
        // Tolerant read: plain object, JSON string, or IFilter wrapper.
        // UNREADABLE conditions fail the node loudly — silently degrading to
        // a match-all filter would take the true branch on broken configs.
        const conditions = parseConditions(config.conditions);
        if (conditions === undefined) {
            throw new Error("If node has invalid conditions — expected a Mongo-style filter object (or a JSON string of one)");
        }
        const matches = new Query(conditions).test(inputs);
        return { outputs: { result: matches }, branch: matches ? "true" : "false" };
    }
}
