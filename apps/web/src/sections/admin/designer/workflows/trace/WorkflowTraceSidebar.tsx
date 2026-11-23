import type { IWorkflowJobRecord, IWorkflowNodeRun } from '../workflowTypes';
import { useCallback } from 'react';
import { Alert, Button, Text, Tooltip } from "herp-ui";
import { Box, Chip, Divider } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { formatWorkflowIterationPath } from 'herp-types';
import T from '../../../../../components/translation/Translation';
import { useWorkflowDesignerActions, useWorkflowNodes, useWorkflowSelectedNode } from '../WorkflowDesignerContext';
import { useWorkflowTrace } from './WorkflowTraceContext';
import type { LeftoversCause } from './workflowTrace';
import {
    RUN_STATUS_COLOR,
    formatDurationMs,
    hasUnresolvedLeftovers,
    iterationPathLabel,
    jobLeftovers,
    runDurationMs,
    runIterationPath,
} from './workflowTrace';
import ResolveJobButton from './ResolveJobButton';
import outer from "../../../../../ui/spacing/outerSpacing.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file Sidebar of the workflow designer's trace mode: the job summary (with the notice and
 * resolve action of a run that left records behind — its undo failed, or it was cancelled or
 * crashed after creating them), then every run of the selected canvas node — status, attempt,
 * branch, timing, errors, logs, debug snapshots and, for loop children, the iteration path
 * through every enclosing loop (labelled with the container labels).
 */

/** The notice's explanation per cause of the leftovers. */
const LEFTOVERS_NOTICE: Record<LeftoversCause, string> = {
    undoFailed: 'Its undo failed: records this run created may still exist. Until it is resolved, the workflow cannot run again for the same record.',
    cancelled: 'It was cancelled after creating records, which were not undone. Until it is resolved, the workflow cannot run again for the same record.',
    crashed: 'It crashed after creating records, which were not undone. Until it is resolved, the workflow cannot run again for the same record.',
};

function JsonBlock({ label, value }: { label: string; value: unknown }) {
    return <Box sx={{ mt: 0.5 }}>
        <Text variant="caption" color="muted"><T>{label}</T></Text>
        <Box component="pre" sx={{
            m: 0, p: 1, fontSize: 12, borderRadius: 1,
            bgcolor: 'action.hover', overflow: 'auto', maxHeight: 200,
        }}>
            {JSON.stringify(value, null, 2)}
        </Box>
    </Box>;
}

function NodeRunDetails({ run, labelOf }: { run: IWorkflowNodeRun; labelOf: (containerId: string) => string | undefined }) {
    const duration = runDurationMs(run);
    const path = runIterationPath(run);
    return <Box sx={{ mb: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
            <Chip size="small" color={RUN_STATUS_COLOR[run.status]} label={run.status} />
            <Text variant="caption" color="muted">
                <T>attempt</T> {run.attempt}
                {run.branch ? <> · <T>branch</T> {run.branch}</> : null}
            </Text>
        </Box>
        {path.length > 0 && (
            // The technical path (container ids) is the one engine errors
            // name, e.g. "failed in iteration n2[1].n5[0]".
            <Tooltip title={formatWorkflowIterationPath(path)} placement="left">
                <Text variant="caption" color="muted" component="div">
                    <T>iteration</T> {iterationPathLabel(path, labelOf)}
                </Text>
            </Tooltip>
        )}
        <Text variant="caption" color="muted" component="div">
            {new Date(run.startedAt).toLocaleString()}
            {duration !== undefined ? ` · ${formatDurationMs(duration)}` : ''}
        </Text>
        {run.error && (
            <Text variant="caption" color="error" component="div">{run.error}</Text>
        )}
        {run.logs.length > 0 && (
            <Box sx={{ mt: 0.5 }}>
                {run.logs.map((log, index) => (
                    <Text
                        key={index}
                        variant="caption"
                        component="div"
                        color={log.level === 'error' ? 'error' : log.level === 'warning' ? 'warning' : 'muted'}
                    >
                        [{log.level}] {log.message}
                    </Text>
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
                <Text key={index} variant="caption" component="div">
                    {item.message ? `${item.nodeId}: ${item.message}` : item.nodeId}
                </Text>
            ))}
            {leftovers.omitted > 0 && (
                <Text variant="caption" component="div">… +{leftovers.omitted}</Text>
            )}
            <Box sx={{ mt: 1 }}>
                <ResolveJobButton jobId={job._id} onResolved={onResolved} />
            </Box>
        </Alert>;
    }
    if (job.compensationIncomplete && job.compensationResolvedAt) {
        return <Text variant="caption" color="muted" component="div">
            <T>Its leftovers were resolved</T> · {new Date(job.compensationResolvedAt).toLocaleString()}
        </Text>;
    }
    return null;
}

/**
 * Sidebar of the trace mode: job summary on top, then the runs of the
 * selected canvas node (loop children list one entry per iteration, with
 * its iteration path). Input/output snapshots only exist on debug jobs —
 * milestone traces show status/timing/branch/logs.
 */
export default function WorkflowTraceSidebar() {
    const trace = useWorkflowTrace();
    const { setTraceJob } = useWorkflowDesignerActions();
    const selectedNode = useWorkflowSelectedNode();
    const nodes = useWorkflowNodes();
    const labelOf = useCallback((containerId: string): string | undefined => {
        const container = nodes.find((node) => node.id === containerId);
        return container ? container.data.label ?? container.data.descriptor.label : undefined;
    }, [nodes]);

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
            <Text variant="h6">{job?.workflowName ?? ''}</Text>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                {job && <Chip size="small" label={job.status} />}
                {trace.live && <Chip size="small" color="info" variant="outlined" label={<T>live</T>} />}
                {job?.debug && <Chip size="small" variant="outlined" label={<T>debug</T>} />}
            </Box>
            {job && (
                <Text variant="caption" color="muted" component="div">
                    {new Date(job.createdAt).toLocaleString()}
                </Text>
            )}
            {job?.error && (
                <Text variant="caption" color="error" component="div">{job.error}</Text>
            )}
            {job && <LeftoversNotice job={job} onResolved={trace.refresh} />}
        </Box>

        <Divider sx={{ my: 1.5 }} />

        {!selectedNode && (
            <Text variant="body2" color="muted">
                <T>Select a node on the canvas to inspect its runs.</T>
            </Text>
        )}
        {selectedNode && (
            <>
                <Text className={u.mb1} variant="subtitle2">
                    {selectedNode.data.label ?? selectedNode.data.descriptor.label}
                    {nodeInfo?.iterations !== undefined ? ` · ${nodeInfo.iterations} iterations` : ''}
                </Text>
                {(!nodeInfo || nodeInfo.runs.length === 0) && (
                    <Text variant="body2" color="muted">
                        <T>This node did not run in this job.</T>
                    </Text>
                )}
                {nodeInfo?.runs.map((run, index) => (
                    <NodeRunDetails key={`${run.nodeId}-${index}`} run={run} labelOf={labelOf} />
                ))}
            </>
        )}
    </Box>;
}
