import type { IListResponse, IWorkflowJobSummaryWire } from 'herp-types';
import type { MouseEvent } from 'react';
import { Icon, IconButton, List, ListItem, ListItemButton, ListItemText, Stack, StatusChip, Text, Tooltip } from "herp-ui";
import { useCallback, useMemo, useState } from 'react';
import Axios from 'axios';
import Config from '../../../../../Config';
import T, { useT } from '../../../../../components/translation/Translation';
import { useSystemLogMessage } from '../../../../../components/systemLogMessages/SystemLogMessagesContext';
import { clientMessage } from '../../../../../components/systemLogMessages/utils';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useWorkflowDesignerActions, useWorkflowMeta } from '../WorkflowDesignerContext';
import { isActiveJobStatus } from '../workflowTypes';
import { JOB_STATUS_COLOR, formatDurationMs, hasUnresolvedLeftovers, jobDurationMs } from './workflowTrace';
import ResolveJobButton from './ResolveJobButton';
import u from "../../../../../ui/layout/utils.module.css";
import styles from "./WorkflowRunsPanel.module.css";

/**
 * @file The workflow designer's "Runs" tab: the jobs of the loaded workflow with status, cancel
 * for active jobs and the resolve action for runs that left records behind (a failed undo, or
 * cancelled or crashed after creating them).
 */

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
    const t = useT();
    const meta = useWorkflowMeta();
    const { setTraceJob } = useWorkflowDesignerActions();
    const { addMessage } = useSystemLogMessage();
    const [cancelling, setCancelling] = useState<string | undefined>(undefined);

    const workflowHid = typeof meta._hid === 'string' && meta._hid ? meta._hid : undefined;
    const path = useMemo(() => (workflowHid
        ? `/workflows/jobs?workflowHid=${encodeURIComponent(workflowHid)}&limit=50`
        : undefined), [workflowHid]);
    const { data, refetch, isFetching } = useConfiguration<IListResponse<IWorkflowJobSummaryWire>>(path, {
        // Runtime state, not configuration: show the current jobs on every visit.
        staleTime: 0,
        cacheTime: 0,
    });

    const handleCancel = useCallback(async (event: MouseEvent, jobId: string) => {
        event.stopPropagation();
        setCancelling(jobId);
        try {
            await Axios.post<{ cancelled: boolean }>(`${Config.backend_uri}/workflows/jobs/${jobId}/cancel`);
            addMessage(clientMessage({ title: t('Workflow'), message: t('Cancelled the job'), variant: 'success' }));
        } catch {
            // The interceptor already reported the server's answer.
        } finally {
            setCancelling(undefined);
            void refetch();
        }
    }, [addMessage, refetch, t]);

    if (!workflowHid) {
        return <Text className={u.p2} variant="body2" color="muted">
            <T>Save the workflow first — runs appear here once it exists.</T>
        </Text>;
    }

    const jobs = data?.data ?? [];

    return <div>
        <Stack direction="row" alignItems="center" justifyContent="space-between" className={styles.header}>
            <Text variant="caption" color="muted">
                {jobs.length} <T>runs</T>
            </Text>
            <Tooltip title={t('Refresh')}>
                <IconButton size="small" aria-label={t('Refresh')} onClick={() => { void refetch(); }} disabled={isFetching}>
                    <Icon name="refresh" size="md" />
                </IconButton>
            </Tooltip>
        </Stack>
        {jobs.length === 0 && (
            <Text className={u.p2} variant="body2" color="muted">
                <T>No runs yet.</T>
            </Text>
        )}
        <List dense disablePadding className={styles.list}>
            {jobs.map((job) => {
                const duration = jobDurationMs(job);
                const active = isActiveJobStatus(job.status);
                const leftovers = hasUnresolvedLeftovers(job);
                return <ListItem key={job._id}>
                    <ListItemButton element="div" onClick={() => setTraceJob(job._id)}>
                        <ListItemText
                            primary={
                                <Stack direction="row" alignItems="center" spacing={0.5} component="span">
                                    <StatusChip color={JOB_STATUS_COLOR[job.status]} label={t(job.status)} />
                                    {job.error && (
                                        <Tooltip title={job.error}>
                                            <Icon name="error" size="md" className={styles.error} label={t('Error')} />
                                        </Tooltip>
                                    )}
                                    {leftovers && (
                                        <Tooltip title={t('Records of this run were not undone and may still exist')}>
                                            <Icon name="warning_amber" size="md" className={styles.warning} label={t('Leftovers')} />
                                        </Tooltip>
                                    )}
                                </Stack>
                            }
                            secondary={
                                <>
                                    {new Date(job.createdAt).toLocaleString()}
                                    {duration !== undefined ? ` · ${formatDurationMs(duration)}` : ''}
                                </>
                            }
                        />
                        {active && (
                            <Tooltip title={t('Cancel this run')}>
                                <IconButton
                                    size="small"
                                    aria-label={t('Cancel this run')}
                                    disabled={cancelling === job._id}
                                    onClick={(event) => { void handleCancel(event, job._id); }}
                                >
                                    <Icon name="cancel" size="md" />
                                </IconButton>
                            </Tooltip>
                        )}
                        {leftovers && <ResolveJobButton compact jobId={job._id} onResolved={() => { void refetch(); }} />}
                    </ListItemButton>
                </ListItem>;
            })}
        </List>
    </div>;
}
