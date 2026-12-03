import { useQuery } from "@tanstack/react-query";
import { Box } from "@mui/material";
import { StatusChip, Text } from "herp-ui";
import { AdminCard, AdminMenuLink, EmptyLine, ListSkeleton, StatusDot } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";

/**
 * @file The workflow jobs card of the Admin Overview dashboard.
 */

interface IJob { _id: string; workflowName?: string; status: string }
interface IJobList { data: IJob[]; length: number }

const WORKFLOWS_MENU = "Menu.61361db26c193604aec008c6";
const Q = { staleTime: 30_000, retry: false as const, refetchOnWindowFocus: false } as const;

/**
 * Workflow jobs — a quick-info tile: how many jobs are running vs. failed (tinted status chips),
 * plus a short list of the failed ones, each marked by a red dot rather than red text.
 * No filter or pagination, like the home dashboard's short lists.
 */
export default function AdminWorkflowJobsCard() {
    const t = useT();
    const running = useQuery<IJobList>(["/workflows/jobs", "status=running", "limit=1"], Q);
    const failed = useQuery<IJobList>(["/workflows/jobs", "status=failed", "limit=6"], Q);

    const runningCount = running.data?.length;
    const failedJobs = failed.data?.data ?? [];
    const failedCount = failed.data?.length ?? 0;

    return (
        <AdminCard
            title={t("Workflow jobs")}
            icon="account_tree"
            collapsible
            headerAction={<AdminMenuLink hid={WORKFLOWS_MENU} label={t("Manage")} variant="caption" />}
        >
            {running.isLoading || failed.isLoading ? <ListSkeleton rows={2} /> : (
                <>
                    <Box sx={{ display: "flex", gap: 1, mb: failedCount > 0 ? 1 : 0, flexWrap: "wrap" }}>
                        <StatusChip color={runningCount ? "primary" : "grey"} label={t("$count running", { "$count": runningCount ?? 0 })} />
                        <StatusChip color={failedCount ? "red" : "grey"} label={t("$count failed", { "$count": failedCount })} />
                    </Box>
                    {failedCount === 0 ? (
                        <EmptyLine text="No failed jobs." />
                    ) : (
                        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                            {failedJobs.map((job) => (
                                <Box key={job._id} sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
                                    <StatusDot color="var(--herp-color-error)" />
                                    <Text variant="body2" noWrap>{job.workflowName || job._id}</Text>
                                </Box>
                            ))}
                        </Box>
                    )}
                </>
            )}
        </AdminCard>
    );
}
