import type { IListResponse } from 'herp-types';
import type { IWorkflowJobRecord, WorkflowJobStatus } from '../workflowTypes';
import { useCallback, useMemo, useState } from 'react';
import {
    Box, Chip, IconButton, List, ListItemButton, ListItemText, Tooltip, Typography,
} from '@mui/material';
import CancelIcon from '@mui/icons-material/Cancel';
import ErrorIcon from '@mui/icons-material/Error';
import RefreshIcon from '@mui/icons-material/Refresh';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import Axios from 'axios';
import { useSetAtom } from 'jotai';
import Config from '../../../../../Config';
import T from '../../../../../components/translation/Translation';
import { addNotificationAtom } from '../../../../../components/notifications/NotificationContext';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useWorkflowDesignerActions, useWorkflowMeta } from '../WorkflowDesignerContext';
import { isActiveJobStatus } from '../workflowTypes';
import { formatDurationMs, hasUnresolvedLeftovers } from './workflowTrace';
import ResolveJobButton from './ResolveJobButton';

/**
 * @file The workflow designer's "Runs" tab: the jobs of the loaded workflow with status, cancel
 * for active jobs and the resolve action for runs that left records behind (a failed undo, or
 * cancelled or crashed after creating them).
 */

const STATUS_CHIP_COLOR: Record<WorkflowJobStatus, 'default' | 'info' | 'warning' | 'success' | 'error'> = {
    pending: 'default',
    running: 'info',
    suspended: 'warning',
    compensating: 'warning',
    done: 'success',
    failed: 'error',
    cancelled: 'default',
    compensated: 'error',
};

function jobDurationMs(job: IWorkflowJobRecord): number | undefined {
    const start = job.startedAt ?? job.createdAt;
    const end = job.endedAt;
    if (!start || !end) return undefined;
    const ms = Date.parse(end) - Date.parse(start);
    return Number.isNaN(ms) ? undefined : Math.max(0, ms);
}

/**
 * The "Runs" sidebar tab: jobs of the loaded workflow, newest first.
 * Selecting one enters trace mode (canvas overlay); active jobs can be
 * cancelled right here, and a run that left records behind (a failed undo,
 * or cancelled or crashed after creating them) is marked and can be
 * resolved. The list itself is a one-shot fetch with a
 * manual refresh — LIVE updates happen per selected job via the
 * SharedDocument join in WorkflowTraceProvider.
 */
export default function WorkflowRunsPanel() {
    const meta = useWorkflowMeta();
    const { setTraceJob } = useWorkflowDesignerActions();
    const notify = useSetAtom(addNotificationAtom);
    const [cancelling, setCancelling] = useState<string | undefined>(undefined);

    const workflowHid = typeof meta._hid === 'string' && meta._hid ? meta._hid : undefined;
    const path = useMemo(() => (workflowHid
        ? `/workflows/jobs?workflowHid=${encodeURIComponent(workflowHid)}&limit=50`
        : undefined), [workflowHid]);
    const { data, refetch, isFetching } = useConfiguration<IListResponse<IWorkflowJobRecord>>(path, {
        // Runtime state, not configuration: show the current jobs on every visit.
        staleTime: 0,
        cacheTime: 0,
    });

    const handleCancel = useCallback(async (jobId: string) => {
        setCancelling(jobId);
        try {
            await Axios.post<{ cancelled: boolean }>(`${Config.backend_uri}/workflows/jobs/${jobId}/cancel`);
            notify({ title: 'Workflow', message: 'Cancelled the job', severity: 'success' });
        } catch (error) {
            notify({
                title: 'Workflow',
                message: error instanceof Error ? error.message : 'Cancelling the job failed',
                severity: 'error',
            });
        } finally {
            setCancelling(undefined);
            void refetch();
        }
    }, [notify, refetch]);

    if (!workflowHid) {
        return <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
            <T>Save the workflow first — runs appear here once it exists.</T>
        </Typography>;
    }

    const jobs = data?.data ?? [];

    return <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1 }}>
            <Typography variant="caption" color="text.secondary">
                {jobs.length} <T>runs</T>
            </Typography>
            <IconButton size="small" onClick={() => { void refetch(); }} disabled={isFetching}>
                <RefreshIcon fontSize="small" />
            </IconButton>
        </Box>
        {jobs.length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                <T>No runs yet.</T>
            </Typography>
        )}
        <List dense sx={{ maxHeight: '60vh', overflow: 'auto', padding: 0 }}>
            {jobs.map((job) => {
                const duration = jobDurationMs(job);
                const active = isActiveJobStatus(job.status);
                const leftovers = hasUnresolvedLeftovers(job);
                return (
                    <ListItemButton key={job._id} onClick={() => setTraceJob(job._id)}>
                        <ListItemText
                            primary={
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                    <Chip size="small" color={STATUS_CHIP_COLOR[job.status]} label={job.status} />
                                    {job.error && (
                                        <Tooltip title={job.error}>
                                            <ErrorIcon color="error" fontSize="small" />
                                        </Tooltip>
                                    )}
                                    {leftovers && (
                                        <Tooltip title={<T>Records of this run were not undone and may still exist</T>}>
                                            <WarningAmberIcon color="warning" fontSize="small" />
                                        </Tooltip>
                                    )}
                                </Box>
                            }
                            secondary={
                                <>
                                    {new Date(job.createdAt).toLocaleString()}
                                    {duration !== undefined ? ` · ${formatDurationMs(duration)}` : ''}
                                </>
                            }
                        />
                        {active && (
                            <Tooltip title={<T>Cancel this run</T>}>
                                <span>
                                    <IconButton
                                        size="small"
                                        edge="end"
                                        disabled={cancelling === job._id}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            void handleCancel(job._id);
                                        }}
                                    >
                                        <CancelIcon fontSize="small" />
                                    </IconButton>
                                </span>
                            </Tooltip>
                        )}
                        {leftovers && <ResolveJobButton compact jobId={job._id} onResolved={() => { void refetch(); }} />}
                    </ListItemButton>
                );
            })}
        </List>
    </Box>;
}
