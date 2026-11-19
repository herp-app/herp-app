import type { IWorkflowJobRecord, IWorkflowNodeRun } from '../workflowTypes';
import { Alert } from "herp-ui";
import { Box, Button, Chip, Divider, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import T from '../../../../../components/translation/Translation';
import { useWorkflowDesignerActions, useWorkflowSelectedNode } from '../WorkflowDesignerContext';
import { useWorkflowTrace } from './WorkflowTraceContext';
import type { LeftoversCause } from './workflowTrace';
import { RUN_STATUS_COLOR, formatDurationMs, hasUnresolvedLeftovers, jobLeftovers, runDurationMs } from './workflowTrace';
import ResolveJobButton from './ResolveJobButton';
import outer from "../../../../../ui/spacing/outerSpacing.module.css";

/**
 * @file Sidebar of the workflow designer's trace mode: the job summary (with the notice and
 * resolve action of a run that left records behind — its undo failed, or it was cancelled or
 * crashed after creating them) and the runs of the selected canvas node.
 */

/** The notice's explanation per cause of the leftovers. */
const LEFTOVERS_NOTICE: Record<LeftoversCause, string> = {
    undoFailed: 'Its undo failed: records this run created may still exist. Until it is resolved, the workflow cannot run again for the same record.',
    cancelled: 'It was cancelled after creating records, which were not undone. Until it is resolved, the workflow cannot run again for the same record.',
    crashed: 'It crashed after creating records, which were not undone. Until it is resolved, the workflow cannot run again for the same record.',
};

function JsonBlock({ label, value }: { label: string; value: unknown }) {
    return <Box sx={{ mt: 0.5 }}>
        <Typography variant="caption" color="text.secondary"><T>{label}</T></Typography>
        <Box component="pre" sx={{
            m: 0, p: 1, fontSize: 12, borderRadius: 1,
            bgcolor: 'action.hover', overflow: 'auto', maxHeight: 200,
        }}>
            {JSON.stringify(value, null, 2)}
        </Box>
    </Box>;
}

function NodeRunDetails({ run }: { run: IWorkflowNodeRun }) {
    const duration = runDurationMs(run);
    return <Box sx={{ mb: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
            <Chip size="small" color={RUN_STATUS_COLOR[run.status]} label={run.status} />
            <Typography variant="caption" color="text.secondary">
                <T>attempt</T> {run.attempt}
                {run.branch ? <> · <T>branch</T> {run.branch}</> : null}
            </Typography>
        </Box>
        <Typography variant="caption" color="text.secondary" component="div">
            {new Date(run.startedAt).toLocaleString()}
            {duration !== undefined ? ` · ${formatDurationMs(duration)}` : ''}
        </Typography>
        {run.error && (
            <Typography variant="caption" color="error" component="div">{run.error}</Typography>
        )}
        {run.logs.length > 0 && (
            <Box sx={{ mt: 0.5 }}>
                {run.logs.map((log, index) => (
                    <Typography
                        key={index}
                        variant="caption"
                        component="div"
                        color={log.level === 'error' ? 'error' : log.level === 'warning' ? 'warning.main' : 'text.secondary'}
                    >
                        [{log.level}] {log.message}
                    </Typography>
                ))}
            </Box>
        )}
        {run.inputs !== undefined && <JsonBlock label="Inputs" value={run.inputs} />}
        {run.outputs !== undefined && <JsonBlock label="Outputs" value={run.outputs} />}
    </Box>;
}

/** A run that left records behind: why, what was left, and the admin's resolve action. */
function LeftoversNotice({ job, onResolved }: { job: IWorkflowJobRecord; onResolved: () => void }) {
    if (hasUnresolvedLeftovers(job)) {
        const leftovers = jobLeftovers(job);
        return <Alert severity="warning" className={outer.mt1}>
            <T>{LEFTOVERS_NOTICE[leftovers.cause]}</T>
            {leftovers.items.map((item, index) => (
                <Typography key={index} variant="caption" component="div">
                    {item.message ? `${item.nodeId}: ${item.message}` : item.nodeId}
                </Typography>
            ))}
            {leftovers.omitted > 0 && (
                <Typography variant="caption" component="div">… +{leftovers.omitted}</Typography>
            )}
            <Box sx={{ mt: 1 }}>
                <ResolveJobButton jobId={job._id} onResolved={onResolved} />
            </Box>
        </Alert>;
    }
    if (job.compensationIncomplete && job.compensationResolvedAt) {
        return <Typography variant="caption" color="text.secondary" component="div">
            <T>Its leftovers were resolved</T> · {new Date(job.compensationResolvedAt).toLocaleString()}
        </Typography>;
    }
    return null;
}

/**
 * Sidebar of the trace mode: job summary on top, then the runs of the
 * selected canvas node (loop children list one entry per iteration).
 * Input/output snapshots only exist on debug jobs — milestone traces show
 * status/timing/branch/logs.
 */
export default function WorkflowTraceSidebar() {
    const trace = useWorkflowTrace();
    const { setTraceJob } = useWorkflowDesignerActions();
    const selectedNode = useWorkflowSelectedNode();

    if (!trace) return null;
    const { job } = trace;
    const nodeInfo = selectedNode ? trace.nodeTraces.get(selectedNode.id) : undefined;

    return <Box sx={{ p: 1 }}>
        <Button
            size="small"
            startIcon={<ArrowBackIcon />}
            onClick={() => setTraceJob(undefined)}
        >
            <T>Back to editing</T>
        </Button>

        <Box sx={{ mt: 1 }}>
            <Typography variant="h6">{job?.workflowName ?? ''}</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                {job && <Chip size="small" label={job.status} />}
                {trace.live && <Chip size="small" color="info" variant="outlined" label={<T>live</T>} />}
                {job?.debug && <Chip size="small" variant="outlined" label={<T>debug</T>} />}
            </Box>
            {job && (
                <Typography variant="caption" color="text.secondary" component="div">
                    {new Date(job.createdAt).toLocaleString()}
                </Typography>
            )}
            {job?.error && (
                <Typography variant="caption" color="error" component="div">{job.error}</Typography>
            )}
            {job && <LeftoversNotice job={job} onResolved={trace.refresh} />}
        </Box>

        <Divider sx={{ my: 1.5 }} />

        {!selectedNode && (
            <Typography variant="body2" color="text.secondary">
                <T>Select a node on the canvas to inspect its runs.</T>
            </Typography>
        )}
        {selectedNode && (
            <>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    {selectedNode.data.label ?? selectedNode.data.descriptor.label}
                    {nodeInfo?.iterations !== undefined ? ` · ${nodeInfo.iterations} iterations` : ''}
                </Typography>
                {(!nodeInfo || nodeInfo.runs.length === 0) && (
                    <Typography variant="body2" color="text.secondary">
                        <T>This node did not run in this job.</T>
                    </Typography>
                )}
                {nodeInfo?.runs.map((run, index) => (
                    <NodeRunDetails key={`${run.nodeId}-${index}`} run={run} />
                ))}
            </>
        )}
    </Box>;
}
