import { Chip, Tooltip } from '@mui/material';
import { RUN_STATUS_COLOR, formatDurationMs, lastRunCanvasNodeId } from './workflowTrace';
import { useWorkflowTrace } from './WorkflowTraceContext';

/**
 * The per-node status badge of the trace overlay: status color, duration of
 * the latest run, run count for loop children. Suspended nodes and the
 * execution frontier of a running job pulse. Renders nothing while editing
 * or for nodes without runs (those are dimmed by their node component).
 */
export default function NodeTraceBadge({ nodeId }: { nodeId: string }) {
    const trace = useWorkflowTrace();
    if (!trace) return null;
    const info = trace.nodeTraces.get(nodeId);
    if (!info || info.runs.length === 0) return null;

    const lastRun = info.runs[info.runs.length - 1];
    const parts: string[] = [info.status];
    if (info.durationMs !== undefined) parts.push(formatDurationMs(info.durationMs));
    if (info.runs.length > 1) parts.push(`×${info.runs.length}`);

    const isFrontier = trace.job?.status === 'running'
        && lastRunCanvasNodeId(trace.job.nodeRuns) === nodeId;
    const pulse = info.status === 'suspended' || isFrontier;

    const badge = <Chip
        size="small"
        color={RUN_STATUS_COLOR[info.status]}
        label={parts.join(' · ')}
        sx={{
            position: 'absolute',
            top: -12,
            right: -8,
            zIndex: 10,
            pointerEvents: lastRun.error ? 'auto' : 'none',
            ...(pulse && {
                animation: 'workflowTracePulse 1.4s ease-in-out infinite',
                '@keyframes workflowTracePulse': {
                    '0%': { opacity: 1 },
                    '50%': { opacity: 0.45 },
                    '100%': { opacity: 1 },
                },
            }),
        }}
    />;

    return lastRun.error
        ? <Tooltip title={lastRun.error} placement="top">{badge}</Tooltip>
        : badge;
}
