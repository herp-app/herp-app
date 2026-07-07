import { Query } from "mingo";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";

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
        const conditions = (config.conditions ?? {}) as Record<string, unknown>;
        const matches = new Query(conditions).test(inputs);
        return { outputs: { result: matches }, branch: matches ? "true" : "false" };
    }
}
