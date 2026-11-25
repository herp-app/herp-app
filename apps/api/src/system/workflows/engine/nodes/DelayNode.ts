import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file Node type `workflow/utility/delay`: parks the job for a number of seconds; declared as
 * always suspending, so it is refused inside loop containers at save.
 */

/**
 * Parks the job for a duration. Suspend-not-block: the runner slot is
 * released immediately; the runner's poll loop wakes the job once wakeAt
 * has passed and this node completes on its resumed run.
 */
export class DelayNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.delay,
        group: "utility",
        label: "Delay",
        description: "Pause the workflow for a duration (does not block a runner)",
        icon: "hourglass_empty",
    };

    public override readonly summary = ["{inputs.seconds}s"];

    /** Even zero seconds park the job once — never inside a loop body. */
    public override readonly alwaysSuspends = true;

    public override readonly inputSchema = {
        seconds: field("seconds", "number", "Seconds", {
            description: "How long to pause; expressions allowed",
            options: { min: 0 },
        }),
    };

    public override readonly outputSchema = {
        wokenAt: field("wokenAt", "string", "Woken at"),
    };

    public async execute({ inputs, resuming }: INodeExecuteArgs): Promise<INodeOutcome> {
        if (resuming) {
            return { outputs: { wokenAt: new Date().toISOString() } };
        }
        const raw = inputs.seconds;
        const seconds = typeof raw === "number" ? raw : Number(raw);
        if (!Number.isFinite(seconds) || seconds < 0) {
            throw new Error("Delay node requires a non-negative numeric `seconds` input");
        }
        return {
            suspend: {
                reason: "delay",
                wakeAt: new Date(Date.now() + seconds * 1000),
            },
        };
    }
}
