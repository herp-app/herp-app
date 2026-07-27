import type { INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * Structural annotation box for the canvas — no logic, no branches, no
 * scheduling: the engine filters decorative nodes out of the graph before
 * planning, save validation rejects edges touching them. The designer
 * renders the box behind the regular nodes (resizable, label + comment top
 * left) so authors can visually group related nodes.
 */
export class CommentNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.comment,
        group: "utility",
        label: "Comment",
        description: "Structural annotation box — never executes",
        icon: "sticky_note_2",
    };

    public override readonly branches: string[] = [];

    public override readonly decorative: boolean = true;

    /** Never reached — the engine excludes decorative nodes from scheduling. */
    public async execute(): Promise<INodeOutcome> {
        return { outputs: {} };
    }
}
