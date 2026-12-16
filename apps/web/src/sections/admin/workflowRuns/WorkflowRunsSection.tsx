import type { IListResponse, IWorkflowJobSummaryWire, WorkflowJobStatus, WorkflowJobStatusCounts } from "herp-types";
import type { MouseEvent } from "react";
import { useCallback, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import Axios from "axios";
import { WORKFLOW_JOB_STATUSES } from "herp-types";
import {
    Chip,
    Icon,
    IconButton,
    StatusChip,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TablePagination,
    TableRow,
    Text,
    Tooltip,
} from "herp-ui";
import Config from "../../../Config";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { useT } from "../../../components/translation/Translation";
import { useSystemLogMessage } from "../../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../../components/systemLogMessages/utils";
import { UserNameById } from "../../../components/timeline/timelineShared";
import Section from "../../../ui/section/Section";
import SectionContent from "../../../ui/section/SectionContent";
import SectionHeader from "../../../ui/section/SectionHeader";
import useConfiguration from "../../../utils/useConfiguration";
import { getAdminMenu } from "../adminMenuItems";
import { requestedTraceJobAtom } from "../designer/workflows/WorkflowDesignerContext";
import { isActiveJobStatus } from "../designer/workflows/workflowTypes";
import { JOB_STATUS_COLOR, formatDurationMs, hasUnresolvedLeftovers, jobDurationMs } from "../designer/workflows/trace/workflowTrace";
import ResolveJobButton from "../designer/workflows/trace/ResolveJobButton";
import { RUNS_PAGE_SIZES, RUNS_REFRESH_MS, concurrencyLabel, runsCountsPath, runsListPath, totalOfCounts } from "./workflowRuns";
import { workflowRunsStatusAtom } from "./workflowRunsState";
import styles from "./WorkflowRunsSection.module.css";

/**
 * @file The admin page "Workflow runs": the runs of all workflows. Above, one chip per status with
 * its count (a click filters the table); below, a table of the runs, newest first, with their
 * settings, marks for errors and leftovers, cancel for active runs and resolve for runs that left
 * records behind. Counts and table reload every few seconds and on the refresh button. A click on a
 * run opens its workflow in the designer, straight in trace mode.
 */

/** Runtime state, not configuration: always ask again, and keep asking while the page is open. */
const LIVE_QUERY = { staleTime: 0, cacheTime: 0, refetchInterval: RUNS_REFRESH_MS, keepPreviousData: true } as const;

export default function WorkflowRunsSection() {
    const t = useT();
    const { go } = useTabNavigate();
    const { addMessage } = useSystemLogMessage();
    const [status, setStatus] = useAtom(workflowRunsStatusAtom);
    const setRequestedTrace = useSetAtom(requestedTraceJobAtom);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(RUNS_PAGE_SIZES[0]);
    const [cancelling, setCancelling] = useState<string | undefined>(undefined);

    const counts = useConfiguration<WorkflowJobStatusCounts>(runsCountsPath(), LIVE_QUERY);
    const runs = useConfiguration<IListResponse<IWorkflowJobSummaryWire>>(runsListPath({ status, page, rowsPerPage }), LIVE_QUERY);

    const refetchCounts = counts.refetch;
    const refetchRuns = runs.refetch;
    const reload = useCallback(() => {
        void refetchCounts();
        void refetchRuns();
    }, [refetchCounts, refetchRuns]);

    const pickStatus = (next: WorkflowJobStatus | undefined) => {
        setStatus(next);
        setPage(0);
    };

    const openTrace = (job: IWorkflowJobSummaryWire) => {
        setRequestedTrace({ workflowHid: job.workflowHid, jobId: job._id });
        go(getAdminMenu("workflowEdit"), { _hid: job.workflowHid });
    };

    const cancel = async (event: MouseEvent, jobId: string) => {
        event.stopPropagation();
        setCancelling(jobId);
        try {
            await Axios.post<{ cancelled: boolean }>(`${Config.backend_uri}/workflows/jobs/${jobId}/cancel`);
            addMessage(clientMessage({ title: t("Workflow"), message: t("Cancelled the job"), variant: "success" }));
        } catch {
            // The interceptor already reported the server's answer.
        } finally {
            setCancelling(undefined);
            reload();
        }
    };

    const jobs = runs.data?.data ?? [];

    return <Section>
        <SectionHeader
            title={t("Workflow runs")}
            actions={
                <Tooltip title={t("Refresh")}>
                    <IconButton aria-label={t("Refresh")} onClick={reload} disabled={runs.isFetching}>
                        <Icon name="refresh" size="md" />
                    </IconButton>
                </Tooltip>
            }
        />
        <SectionContent>
            <div className={styles.page}>
                <div className={styles.chips}>
                    <Chip
                        label={`${t("All")} ${totalOfCounts(counts.data)}`}
                        selected={status === undefined}
                        onClick={() => pickStatus(undefined)}
                    />
                    {WORKFLOW_JOB_STATUSES.map((each) => {
                        const count = counts.data?.[each] ?? 0;
                        return <Chip
                            key={each}
                            label={`${t(each)} ${count}`}
                            color={count > 0 ? JOB_STATUS_COLOR[each] : "default"}
                            selected={status === each}
                            onClick={() => pickStatus(status === each ? undefined : each)}
                        />;
                    })}
                </div>
                <TableContainer variant="outlined">
                    <Table size="small">
                        <TableHead>
                            <TableRow>
                                <TableCell>{t("Started")}</TableCell>
                                <TableCell>{t("Workflow")}</TableCell>
                                <TableCell>{t("Status")}</TableCell>
                                <TableCell>{t("Priority")}</TableCell>
                                <TableCell>{t("Concurrency")}</TableCell>
                                <TableCell>{t("Debug")}</TableCell>
                                <TableCell>{t("Triggered by")}</TableCell>
                                <TableCell align="right">{t("Duration")}</TableCell>
                                <TableCell />
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {jobs.length === 0 && <TableRow>
                                <TableCell colSpan={9}>
                                    <Text variant="body2" color="muted">{runs.isLoading ? t("Loading…") : t("No runs yet.")}</Text>
                                </TableCell>
                            </TableRow>}
                            {jobs.map((job) => <RunRow
                                key={job._id}
                                job={job}
                                cancelling={cancelling === job._id}
                                onOpen={() => openTrace(job)}
                                onCancel={(event) => { void cancel(event, job._id); }}
                                onResolved={reload}
                            />)}
                        </TableBody>
                    </Table>
                </TableContainer>
                <TablePagination
                    count={runs.data?.length ?? 0}
                    page={page}
                    rowsPerPage={rowsPerPage}
                    rowsPerPageOptions={RUNS_PAGE_SIZES}
                    onPageChange={(_event, next) => setPage(next)}
                    onRowsPerPageChange={(next) => { setRowsPerPage(next); setPage(0); }}
                    labelRowsPerPage={t("Rows per page:")}
                    labelDisplayedRows={({ from, to, count }) => t("$from–$to of $count", { $from: from, $to: to, $count: count })}
                />
            </div>
        </SectionContent>
    </Section>;
}

/** One run: its start, workflow, status (with why it waits), settings, marks and actions. */
function RunRow({ job, cancelling, onOpen, onCancel, onResolved }: {
    job: IWorkflowJobSummaryWire;
    cancelling: boolean;
    onOpen: () => void;
    onCancel: (event: MouseEvent) => void;
    onResolved: () => void;
}) {
    const t = useT();
    const duration = jobDurationMs(job);
    const leftovers = hasUnresolvedLeftovers(job);
    const concurrency = concurrencyLabel(job);
    const waiting = job.waitState
        ? [job.waitState.reason, job.waitState.wakeAt ? new Date(job.waitState.wakeAt).toLocaleString() : undefined].filter(Boolean).join(" · ")
        : undefined;
    const settings = [
        job.timeoutSeconds !== undefined ? t("Timeout $seconds s", { $seconds: job.timeoutSeconds }) : undefined,
        job.runAsHid ? <span key="runAs">{t("Runs as")} <UserNameById hid={job.runAsHid} /></span> : undefined,
    ].filter(Boolean);

    return <TableRow hover className={styles.row} onClick={onOpen}>
        <TableCell className={styles.nowrap}>{new Date(job.createdAt).toLocaleString()}</TableCell>
        <TableCell>{job.workflowName || job.workflowHid}</TableCell>
        <TableCell>
            <div className={styles.marks}>
                <Tooltip title={waiting}>
                    <StatusChip color={JOB_STATUS_COLOR[job.status]} label={t(job.status)} />
                </Tooltip>
                {job.error && <Tooltip title={job.error}>
                    <Icon name="error" size="md" className={styles.error} label={t("Error")} />
                </Tooltip>}
                {leftovers && <Tooltip title={t("Records of this run were not undone and may still exist")}>
                    <Icon name="warning_amber" size="md" className={styles.warning} label={t("Leftovers")} />
                </Tooltip>}
            </div>
        </TableCell>
        <TableCell>
            <Tooltip title={settings.length > 0 ? <>{settings.map((part, index) => <div key={index}>{part}</div>)}</> : undefined}>
                <span>{t(job.priority ?? "normal")}</span>
            </Tooltip>
        </TableCell>
        <TableCell>{concurrency ?? ""}</TableCell>
        <TableCell>{job.debug && <Icon name="bug_report" size="md" label={t("Debug")} />}</TableCell>
        <TableCell>{job.triggeredByHid ? <UserNameById hid={job.triggeredByHid} /> : ""}</TableCell>
        <TableCell align="right" className={styles.nowrap}>{duration !== undefined ? formatDurationMs(duration) : ""}</TableCell>
        <TableCell>
            <div className={styles.actions}>
                {isActiveJobStatus(job.status) && <Tooltip title={t("Cancel this run")}>
                    <IconButton size="small" aria-label={t("Cancel this run")} disabled={cancelling} onClick={onCancel}>
                        <Icon name="cancel" size="md" />
                    </IconButton>
                </Tooltip>}
                {leftovers && <ResolveJobButton compact jobId={job._id} onResolved={onResolved} />}
            </div>
        </TableCell>
    </TableRow>;
}
