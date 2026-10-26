import type { IValues } from "../../fields/BaseCollection.js";
import type { INodeRun, IWorkflowJobRecord } from "./types.js";

/**
 * @file Shared job sanitization/projection helpers used by BOTH read surfaces of a
 * job — the REST resolver (full trace) and the live SharedDocument projection
 * (JobDocumentService). Keeping them in one place guarantees the waitState
 * correlation token can never leak through either channel.
 */

/** The waitState correlation token is the resume gate — it must never leave
 *  the engine, not even towards admins reading job traces. The resume and
 *  earlyResume buffers are stripped entirely: earlyResume carries a
 *  correlation token too, and both are engine-internal delivery state. */
export function sanitizeJobRecord(job: IWorkflowJobRecord): IWorkflowJobRecord {
    const { resume: _resume, earlyResume: _earlyResume, ...sanitized } = job;
    if (!sanitized.waitState?.token) return sanitized;
    const { token: _token, ...waitState } = sanitized.waitState;
    return { ...sanitized, waitState };
}

/** JSON-normalize the projection (Dates → ISO strings, `undefined` keys
 *  dropped) so the server-side document is byte-identical to what a client
 *  reconstructs after socket transport — raw Date objects would break the
 *  client's stableStringify integrity check. */
function toJsonValues(value: Record<string, unknown>): IValues {
    const parsed: unknown = JSON.parse(JSON.stringify(value));
    return parsed as IValues;
}

/** Milestone level (plan decision #14): without the workflow debug flag a
 *  trace entry keeps status/timing/branch/error/logs but never the
 *  input/output data snapshots. The compensation snapshot is engine-internal
 *  undo data and never published. */
function projectNodeRun(run: INodeRun, debug: boolean): INodeRun {
    const { compensation: _compensation, ...published } = run;
    if (debug) return published;
    const { inputs: _inputs, outputs: _outputs, ...milestone } = published;
    return milestone;
}

/**
 * Build the live SharedDocument projection of a job record. MongoDB stays
 * the source of truth — this is a read model for observers:
 *   - waitState token stripped (same rule as the REST trace), waitState
 *     payload only with debug,
 *   - milestone level without `workflow.debug`: no `context`, no nodeRun
 *     `inputs`/`outputs` snapshots (only status/timing/errors/logs),
 *   - engine internals never published: workflowSnapshot (the designer holds
 *     the workflow), claim fields, resume/earlyResume buffers (already
 *     stripped by sanitizeJobRecord — earlyResume carries a correlation
 *     token).
 * The document `_hid` is the job id (`WorkflowJob.<hash>`); after JSON
 * normalization the document is the herp-types `IWorkflowJobWire` shape the
 * web trace consumes.
 */
export function projectJobDocument(job: IWorkflowJobRecord): IValues {
    const {
        workflowSnapshot: _workflowSnapshot,
        claimedBy: _claimedBy,
        claimHeartbeat: _claimHeartbeat,
        context,
        nodeRuns,
        waitState,
        ...base
    } = sanitizeJobRecord(job);

    const projected: Record<string, unknown> = {
        ...base,
        _hid: job._id,
        nodeRuns: (nodeRuns ?? []).map(run => projectNodeRun(run, job.debug === true)),
    };
    if (waitState) {
        const { payload, ...safeWaitState } = waitState;
        projected.waitState = job.debug === true && payload !== undefined
            ? { ...safeWaitState, payload }
            : safeWaitState;
    }
    if (job.debug === true) {
        projected.context = context;
    }
    return toJsonValues(projected);
}
