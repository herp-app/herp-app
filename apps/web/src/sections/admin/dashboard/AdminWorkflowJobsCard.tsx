import type { IListResponse, IWorkflowJobSummaryWire, WorkflowJobStatus, WorkflowJobStatusCounts } from "herp-types";
import { useQuery } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { Chip, Stack, Text } from "herp-ui";
import { AdminCard, AdminMenuLink, EmptyLine, ListSkeleton, StatusDot } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { getAdminMenu } from "../adminMenuItems";
import { workflowRunsStatusAtom } from "../workflowRuns/workflowRunsState";

/**
 * @file The workflow jobs card of the Admin Overview dashboard: the number of running and failed
 * runs (each opens the run list filtered on it) and the last failed runs.
 */

const WORKFLOWS_MENU = "Menu.61361db26c193604aec008c6";
const Q = { staleTime: 30_000, retry: false as const, refetchOnWindowFocus: false } as const;

/**
 * Workflow jobs — a quick-info tile: how many jobs are running vs. failed (tinted status chips),
 * plus a short list of the failed ones, each marked by a red dot rather than red text.
 * No filter or pagination, like the home dashboard's short lists.
 */
export default function AdminWorkflowJobsCard() {
    const t = useT();
    const { go } = useTabNavigate();
    const setRunsStatus = useSetAtom(workflowRunsStatusAtom);
    const counts = useQuery<WorkflowJobStatusCounts>(["/workflows/jobs/counts"], Q);
    const failed = useQuery<IListResponse<IWorkflowJobSummaryWire>>(["/workflows/jobs", "status=failed", "limit=6"], Q);

    const runningCount = counts.data?.running ?? 0;
    const failedCount = counts.data?.failed ?? 0;
    const failedJobs = failed.data?.data ?? [];

    const openRuns = (status: WorkflowJobStatus) => {
        setRunsStatus(status);
        go(getAdminMenu("workflowRuns"));
    };

    return (
        <AdminCard
            title={t("Workflow jobs")}
            icon="account_tree"
            collapsible
            headerAction={<AdminMenuLink hid={WORKFLOWS_MENU} label={t("Manage")} variant="caption" />}
        >
            {counts.isLoading || failed.isLoading ? <ListSkeleton rows={2} /> : (
                <Stack spacing={1}>
                    <Stack direction="row" spacing={1} flexWrap="wrap">
                        <Chip color={runningCount ? "primary" : "grey"} label={t("$count running", { "$count": runningCount })} onClick={() => openRuns("running")} />
                        <Chip color={failedCount ? "red" : "grey"} label={t("$count failed", { "$count": failedCount })} onClick={() => openRuns("failed")} />
                    </Stack>
                    {failedCount === 0 ? (
                        <EmptyLine text="No failed jobs." />
                    ) : (
                        <Stack spacing={0.5}>
                            {failedJobs.map((job) => (
                                <Stack key={job._id} direction="row" alignItems="center" spacing={1}>
                                    <StatusDot color="var(--herp-color-error)" />
                                    <Text variant="body2" noWrap>{job.workflowName || job._id}</Text>
                                </Stack>
                            ))}
                        </Stack>
                    )}
                </Stack>
            )}
        </AdminCard>
    );
}
