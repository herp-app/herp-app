import type { IWorkflowIterationStep, WorkflowJobLeftoversCause } from 'herp-types';
import type { IWorkflowJobRecord, IWorkflowNodeRun, WorkflowJobStatus, WorkflowNodeRunStatus } from '../workflowTypes';
import { formatWorkflowIterationPath } from 'herp-types';

/**
 * @file Pure aggregation of a job's `nodeRuns[]` trace into per-canvas-node
 * information, the leftovers of a job that may have left records behind —
 * its undo failed, or it was cancelled or crashed after creating them — and
 * the status colour and duration every run list shows (no React, no Jotai —
 * unit-tested in workflowTrace.spec).
 *
 * Loop child runs carry their real node id plus structured
 * `containerId`/`iteration` fields for the innermost loop and, in nested
 * loops, the full `iterationPath` (see the engine's SubgraphRunner) — they
 * are attributed to the CHILD node on the canvas, and their iterations
 * aggregate onto the container (summed over every enclosing pass).
 */

/** Chip color per run status — the ONE mapping every trace surface uses. */
export const RUN_STATUS_COLOR: Record<WorkflowNodeRunStatus, 'success' | 'error' | 'warning' | 'default'> = {
    done: 'success',
    failed: 'error',
    suspended: 'warning',
    cancelled: 'default',
};

export interface NodeTraceInfo {
    /** All runs of this canvas node in trace order (loop children: one entry
     *  per executed iteration). */
    runs: IWorkflowNodeRun[];
    /** Status of the latest run. */
    status: WorkflowNodeRunStatus;
    /** Duration of the latest run in ms; undefined while it has no end. */
    durationMs?: number;
    /** Containers only: number of iterations their children ran — for a
     *  nested loop summed over every pass of its enclosing loops. */
    iterations?: number;
}

/** Chip color per job status — the ONE mapping every run list uses. */
export const JOB_STATUS_COLOR: Record<WorkflowJobStatus, 'default' | 'info' | 'warning' | 'success' | 'error'> = {
    pending: 'default',
    running: 'info',
    suspended: 'warning',
    compensating: 'warning',
    done: 'success',
    failed: 'error',
    cancelled: 'default',
    compensated: 'error',
};

/** How long a job ran, from its start (or creation) to its end; undefined while it runs. */
export function jobDurationMs(job: { createdAt: string; startedAt?: string; endedAt?: string }): number | undefined {
    if (!job.endedAt) return undefined;
    const ms = Date.parse(job.endedAt) - Date.parse(job.startedAt ?? job.createdAt);
    return Number.isNaN(ms) ? undefined : Math.max(0, ms);
}

export function runDurationMs(run: IWorkflowNodeRun): number | undefined {
    if (!run.endedAt) return undefined;
    const start = Date.parse(run.startedAt);
    const end = Date.parse(run.endedAt);
    if (Number.isNaN(start) || Number.isNaN(end)) return undefined;
    return Math.max(0, end - start);
}

/** The loop iterations a run executed in, outermost first; empty for a
 *  top-level run. Traces recorded before nested loops carry only the
 *  innermost `containerId`/`iteration`. */
export function runIterationPath(run: IWorkflowNodeRun): IWorkflowIterationStep[] {
    if (run.iterationPath && run.iterationPath.length > 0) return run.iterationPath;
    if (run.containerId !== undefined && run.iteration !== undefined) {
        return [{ containerId: run.containerId, iteration: run.iteration }];
    }
    return [];
}

/** Readable iteration path with the containers' canvas labels:
 *  `Positions [3] › Steps [2]` (0-based like `loop.index`; unknown
 *  containers fall back to their id). */
export function iterationPathLabel(
    path: ReadonlyArray<IWorkflowIterationStep>,
    labelOf: (containerId: string) => string | undefined,
): string {
    return path.map((step) => `${labelOf(step.containerId) ?? step.containerId} [${step.iteration}]`).join(' › ');
}

export function buildNodeTraceMap(nodeRuns: IWorkflowNodeRun[]): Map<string, NodeTraceInfo> {
    const map = new Map<string, NodeTraceInfo>();
    // container id → enclosing pass (formatted path, '' on the top level) →
    // iterations seen in that pass. The innermost index repeats across the
    // outer passes, so a nested loop sums its passes.
    const containerPasses = new Map<string, Map<string, number>>();

    const append = (canvasNodeId: string, run: IWorkflowNodeRun): void => {
        const existing = map.get(canvasNodeId);
        if (existing) {
            existing.runs.push(run);
            existing.status = run.status;
            existing.durationMs = runDurationMs(run);
        } else {
            map.set(canvasNodeId, { runs: [run], status: run.status, durationMs: runDurationMs(run) });
        }
    };

    for (const run of nodeRuns) {
        append(run.nodeId, run);
        const path = runIterationPath(run);
        const innermost = path[path.length - 1];
        if (!innermost) continue;
        const enclosing = formatWorkflowIterationPath(path.slice(0, -1));
        const passes = containerPasses.get(innermost.containerId) ?? new Map<string, number>();
        passes.set(enclosing, Math.max(passes.get(enclosing) ?? 0, innermost.iteration + 1));
        containerPasses.set(innermost.containerId, passes);
    }

    // Iterations aggregate onto the container even when the container's own
    // run is missing (e.g. it failed mid-loop before its run was recorded).
    for (const [containerId, passes] of containerPasses) {
        let iterations = 0;
        for (const count of passes.values()) iterations += count;
        const info = map.get(containerId);
        if (info) {
            info.iterations = iterations;
        } else {
            map.set(containerId, { runs: [], status: 'done', iterations });
        }
    }

    return map;
}

/** The canvas node the LAST recorded run belongs to — the execution
 *  frontier of a running job. Approximation by design: the engine records a
 *  run only AFTER the node finished, so the actually-executing node is
 *  unknowable from the trace; the frontier marks where execution has
 *  provably arrived. Loop child runs carry their real node id, so no
 *  translation is needed. */
export function lastRunCanvasNodeId(nodeRuns: IWorkflowNodeRun[]): string | undefined {
    return nodeRuns[nodeRuns.length - 1]?.nodeId;
}

/** Compact duration for badges: "834ms", "2.5s", "3m 20s", "1h 4m". */
export function formatDurationMs(ms: number): string {
    if (ms < 1000) return `${Math.round(ms)}ms`;
    const seconds = ms / 1000;
    if (seconds < 60) return `${Math.round(seconds * 10) / 10}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ${Math.round(seconds % 60)}s`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m`;
}

/** The failure sweep could not undo everything (or the job was cancelled or
 *  crashed after creating records) and no admin resolved the job yet: records
 *  of the job may still exist, its once-per-record trigger is blocked for the
 *  record. */
export function hasUnresolvedLeftovers(job: Pick<IWorkflowJobRecord, 'compensationIncomplete' | 'compensationResolvedAt'> | undefined): boolean {
    return job?.compensationIncomplete === true && !job.compensationResolvedAt;
}

/** The undos that failed, per node run ("compensation failed: …" entries the
 *  engine logs on the run), in trace order. */
export function failedUndos(nodeRuns: IWorkflowNodeRun[]): Array<{ nodeId: string; message: string }> {
    const prefix = 'compensation failed: ';
    return nodeRuns.flatMap(run => run.logs
        .filter(entry => entry.level === 'error' && entry.message.startsWith(prefix))
        .map(entry => ({ nodeId: run.nodeId, message: entry.message.slice(prefix.length) })));
}

/** Why records of a run may still exist: its undo failed, or it was cancelled
 *  or crashed after creating them (neither runs an undo). */
export type LeftoversCause = 'undoFailed' | WorkflowJobLeftoversCause;

/** A job's leftovers for its notice: the cause and, per node, what remained —
 *  the undos that failed, or the records a cancelled or crashed job created
 *  (as the server names them; `omitted` counts those beyond its list). */
export function jobLeftovers(job: Pick<IWorkflowJobRecord, 'leftovers' | 'nodeRuns'>): {
    cause: LeftoversCause;
    items: Array<{ nodeId: string; message: string }>;
    omitted: number;
} {
    if (!job.leftovers) return { cause: 'undoFailed', items: failedUndos(job.nodeRuns), omitted: 0 };
    return {
        cause: job.leftovers.cause,
        items: job.leftovers.effects.map(effect => ({ nodeId: effect.nodeId, message: effect.target ?? '' })),
        omitted: job.leftovers.omitted ?? 0,
    };
}
