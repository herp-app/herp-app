import { useQuery } from "@tanstack/react-query";
import { Box, Chip, Typography } from "@mui/material";
import { AdminCard, AdminMenuLink, EmptyLine, ListSkeleton } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";

interface IJob { _id: string; workflowName?: string; status: string }
interface IJobList { data: IJob[]; length: number }

const WORKFLOWS_MENU = "Menu.61361db26c193604aec008c6";
const Q = { staleTime: 30_000, retry: false as const, refetchOnWindowFocus: false } as const;

/**
 * Workflow jobs — a quick-info tile: how many jobs are running vs. failed, plus
 * a short list of the failed ones (the ones that need attention). No filter or
 * pagination, like the home dashboard's short lists.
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
                        <Chip size="small" color={runningCount ? "info" : "default"} label={t("$count running", { "$count": runningCount ?? 0 })} />
                        <Chip size="small" color={failedCount ? "error" : "default"} label={t("$count failed", { "$count": failedCount })} />
                    </Box>
                    {failedCount === 0 ? (
                        <EmptyLine text="No failed jobs." />
                    ) : (
                        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                            {failedJobs.map((job) => (
                                <Typography key={job._id} variant="body2" noWrap color="error.main">
                                    {job.workflowName || job._id}
                                </Typography>
                            ))}
                        </Box>
                    )}
                </>
            )}
        </AdminCard>
    );
}
