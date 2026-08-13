import { useQuery } from "@tanstack/react-query";
import { Box, Typography } from "@mui/material";
import { AdminCard, AdminMenuLink, EmptyLine, ListSkeleton } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";

interface ITask { _hid: string; title?: string; assigneeRole?: string }
interface ITaskList { data: ITask[]; length: number }

const WORKFLOWS_MENU = "Menu.61361db26c193604aec008c6";

/**
 * Open tasks across all users — the count plus a short list of the newest ones.
 * A quick-info overview; managing them happens in the workflow area.
 */
export default function AdminOpenTasksCard() {
    const t = useT();
    const { data, isLoading } = useQuery<ITaskList>(
        ["/workflows/tasks", "status=open", "limit=6"],
        { staleTime: 30_000, retry: false, refetchOnWindowFocus: false },
    );
    const tasks = data?.data ?? [];
    const count = data?.length ?? 0;

    return (
        <AdminCard
            title={t("Open tasks")}
            icon="assignment"
            collapsible
            headerAction={<AdminMenuLink hid={WORKFLOWS_MENU} label={t("Manage")} variant="caption" />}
        >
            {isLoading ? <ListSkeleton rows={2} /> : count === 0 ? (
                <EmptyLine text="No open tasks." />
            ) : (
                <>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                        {t("$count open tasks", { "$count": count })}
                    </Typography>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                        {tasks.map((task) => (
                            <Typography key={task._hid} variant="body2" noWrap>{task.title || task._hid}</Typography>
                        ))}
                    </Box>
                </>
            )}
        </AdminCard>
    );
}
