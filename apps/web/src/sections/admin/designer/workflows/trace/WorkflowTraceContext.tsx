import React, { createContext, useCallback, useContext, useMemo } from 'react';
import type { IWorkflowJobRecord } from '../workflowTypes';
import { isActiveJobStatus } from '../workflowTypes';
import type { NodeTraceInfo } from './workflowTrace';
import { buildNodeTraceMap } from './workflowTrace';
import { useSharedDocument } from '../../../../../utils/useSharedDocument';
import useConfiguration from '../../../../../utils/useConfiguration';

/**
 * @file Trace mode state of the workflow designer: one job's trace (REST snapshot, live
 * SharedDocument while the job is active) aggregated per canvas node, plus a reload after an
 * admin action on the job.
 */

export interface WorkflowTraceState {
    jobId: string;
    /** The job as currently known — live document (active jobs) or the
     *  one-shot REST trace (finished jobs). */
    job?: IWorkflowJobRecord;
    /** True while the trace arrives via the live SharedDocument. */
    live: boolean;
    nodeTraces: Map<string, NodeTraceInfo>;
    /** Reload the REST snapshot (after an admin action such as resolving the job). */
    refresh: () => void;
}

const WorkflowTraceReactContext = createContext<WorkflowTraceState | null>(null);

/** The active trace (trace mode), or null while editing. */
export function useWorkflowTrace(): WorkflowTraceState | null {
    return useContext(WorkflowTraceReactContext);
}

/** Trace info of one canvas node — undefined outside trace mode or when the
 *  node has not run (yet). */
export function useWorkflowNodeTrace(nodeId: string): NodeTraceInfo | undefined {
    return useContext(WorkflowTraceReactContext)?.nodeTraces.get(nodeId);
}

/**
 * Loads and provides ONE job's trace to the canvas + sidebar. Live jobs use
 * a SharedDocument instead of REST polling. Two data sources feed the same
 * render model:
 *   - every job is fetched ONCE via REST (`/workflows/jobs/:jobId`) — for
 *     finished jobs that is the whole story;
 *   - jobs that are still active (pending/running/suspended) additionally
 *     join the live projection `/workflowJob/<jobId>` — the same
 *     join/patch/sync protocol every SharedDocument consumer speaks; the
 *     live document then wins over the fetch snapshot and keeps updating
 *     until the job finishes (terminal state arrives as a patch too).
 */
export function WorkflowTraceProvider({ jobId, children }: { jobId: string; children: React.ReactNode }) {
    const { data: fetched, refetch } = useConfiguration<IWorkflowJobRecord>(
        `/workflows/jobs/${jobId}`,
        // A job trace is runtime state, not a config: never serve a stale
        // cache entry when the same job is inspected again later.
        { staleTime: 0, cacheTime: 0 },
    );

    const live = fetched !== undefined && isActiveJobStatus(fetched.status);
    // enabled (not a namespace swap): a finished job must not fall back to
    // the root "/" socket — disabled means NO socket at all.
    const { document } = useSharedDocument<IWorkflowJobRecord>({
        namespace: `/workflowJob/${jobId}`,
        enabled: live,
    });

    // The live document is only trusted once it carries THIS job (the hook
    // returns its previous document for one render after a namespace swap).
    const initialized = document !== undefined && (document._id === jobId || document._hid === jobId);
    const job = live && initialized ? document : fetched;
    const refresh = useCallback(() => { void refetch(); }, [refetch]);

    const value = useMemo<WorkflowTraceState>(() => ({
        jobId,
        job,
        live,
        nodeTraces: buildNodeTraceMap(job?.nodeRuns ?? []),
        refresh,
    }), [jobId, job, live, refresh]);

    return <WorkflowTraceReactContext.Provider value={value}>
        {children}
    </WorkflowTraceReactContext.Provider>;
}
