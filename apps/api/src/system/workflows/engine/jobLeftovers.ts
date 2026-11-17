import type { IWorkflowJobLeftoverEffect, IWorkflowJobLeftovers, WorkflowJobLeftoversCause } from "herp-types";
import type { IJobContext, INodeRun, IWorkflowJobRecord } from "./types.js";
import type { WorkflowNodeType } from "./NodeType.js";
import NodeTypeService from "./NodeTypeService.js";
import SystemLogMessageService from "../../systemLogMessages/SystemLogMessageService.js";
import { consoleError } from "../../utils/helper.js";

/**
 * @file The leftovers of a job that ends without undoing what it did: cancelled, or crashed while
 * running, after compensable runs had taken effect (neither path runs the compensation sweep).
 * Names those effects from the runs' compensation snapshots for the job record (which is flagged
 * compensationIncomplete with them, so it blocks its once-per-record trigger until an admin
 * resolves it, like a job whose undo failed) and reports them to the system log. Also the shared
 * rule which runs the compensation sweep would undo.
 */

/** Effects listed on the job record; the rest is only counted (`omitted`). */
const MAX_LISTED_EFFECTS = 100;

/** Would the compensation sweep try to undo this run? Done runs and runs
 *  carrying their undo data (the effect happened before a later step failed),
 *  of a compensable node type — or of one no longer registered that left undo
 *  data (that undo can only fail). */
export function awaitsUndo(run: INodeRun, nodeType: WorkflowNodeType | undefined): boolean {
    if (run.status !== "done" && run.compensation === undefined) { return false; }
    return nodeType ? nodeType.compensable : run.compensation !== undefined;
}

/** The effects of a job that ends now without any undo, in execution order —
 *  undefined when no run took an effect an undo would cover. */
export function jobLeftovers(cause: WorkflowJobLeftoversCause, nodeRuns: INodeRun[], context: IJobContext): IWorkflowJobLeftovers | undefined {
    const effects: IWorkflowJobLeftoverEffect[] = [];
    let total = 0;
    for (const run of nodeRuns) {
        const nodeType = NodeTypeService.getInstance().getNodeType(run.nodeType);
        if (!awaitsUndo(run, nodeType)) { continue; }
        total++;
        if (effects.length >= MAX_LISTED_EFFECTS) { continue; }
        const target = nodeType ? targetOf(nodeType, run, context) : undefined;
        effects.push(target ? { nodeId: run.nodeId, target } : { nodeId: run.nodeId });
    }
    if (total === 0) { return undefined; }
    return total > effects.length ? { cause, effects, omitted: total - effects.length } : { cause, effects };
}

/** What the run affected, as its node type names it — never fails the caller.
 *  Same undo data the sweep would hand compensate(). */
function targetOf(nodeType: WorkflowNodeType, run: INodeRun, context: IJobContext): string | undefined {
    try {
        return nodeType.compensationTarget(run.compensation ?? run.outputs ?? context.nodes[run.nodeId] ?? {});
    } catch (e) {
        consoleError(`Workflow leftovers: naming the effect of node "${run.nodeId}" failed`, e);
        return undefined;
    }
}

/** One line per listed effect, plus the count of the unlisted ones. */
export function describeLeftovers(leftovers: IWorkflowJobLeftovers): string {
    const lines = leftovers.effects.map(effect => `node "${effect.nodeId}"${effect.target ? `: ${effect.target}` : ""}`);
    if (leftovers.omitted) { lines.push(`… and ${leftovers.omitted} more`); }
    return lines.join("\n");
}

/** System log entry of a job that ended with leftovers (never a notification). */
export function logLeftovers(job: Pick<IWorkflowJobRecord, "_id" | "workflowName" | "context" | "error">, leftovers: IWorkflowJobLeftovers): void {
    const contentId = job.context.trigger.contentId;
    const ended = leftovers.cause === "cancelled" ? "was cancelled" : "crashed";
    try {
        SystemLogMessageService.getInstance().log({
            message: `Workflow "${job.workflowName}": job ${job._id} ${ended} after it created records that were not undone — they may still exist`,
            variant: "error",
            source: "server",
            details: `workflow ${job.workflowName} (job ${job._id}): an administrator must check them and resolve the job in the workflow's runs`
                + (typeof contentId === "string" && contentId ? `; until then its once-per-record trigger stays blocked for ${contentId}` : "")
                + `\n${describeLeftovers(leftovers)}`
                + (job.error ? `\n${job.error}` : ""),
        });
    } catch (e) {
        consoleError(`Workflow job ${job._id}: writing the system log failed`, e);
    }
}
