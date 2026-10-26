import type { IWorkflowJobRecord, IWorkflowNodeRun, WorkflowNodeRunStatus } from '../workflowTypes';

/**
 * @file Pure aggregation of a job's `nodeRuns[]` trace into per-canvas-node
 * information, and the leftovers state of a job whose undo failed (no React,
 * no Jotai — unit-tested in workflowTrace.spec).
 *
 * Loop child runs carry their real node id plus structured
 * `containerId`/`iteration` fields (see the engine's SubgraphRunner) — they
 * are attributed to the CHILD node on the canvas, and their iterations
 * aggregate onto the container.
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
    /** Containers only: number of iterations their children ran. */
    iterations?: number;
}

export function runDurationMs(run: IWorkflowNodeRun): number | undefined {
    if (!run.endedAt) return undefined;
    const start = Date.parse(run.startedAt);
    const end = Date.parse(run.endedAt);
    if (Number.isNaN(start) || Number.isNaN(end)) return undefined;
    return Math.max(0, end - start);
}

export function buildNodeTraceMap(nodeRuns: IWorkflowNodeRun[]): Map<string, NodeTraceInfo> {
    const map = new Map<string, NodeTraceInfo>();
    const containerIterations = new Map<string, number>();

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
        if (run.containerId !== undefined && run.iteration !== undefined) {
            const seen = containerIterations.get(run.containerId) ?? 0;
            containerIterations.set(run.containerId, Math.max(seen, run.iteration + 1));
        }
    }

    // Iterations aggregate onto the container even when the container's own
    // run is missing (e.g. it failed mid-loop before its run was recorded).
    for (const [containerId, iterations] of containerIterations) {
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

/** The failure sweep could not undo everything and no admin resolved the job
 *  yet: records of the job may still exist, its once-per-record trigger is
 *  blocked for the record. */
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
