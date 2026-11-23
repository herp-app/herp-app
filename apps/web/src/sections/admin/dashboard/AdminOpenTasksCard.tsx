import { useQuery } from "@tanstack/react-query";
import { Text } from "herp-ui";
import { Box } from "@mui/material";
import { AdminCard, AdminMenuLink, EmptyLine, ListSkeleton } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";
import u from "../../../ui/layout/utils.module.css";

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
                    <Text className={u.mb1} variant="body2" color="muted">
                        {t("$count open tasks", { "$count": count })}
                    </Text>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                        {tasks.map((task) => (
                            <Text key={task._hid} variant="body2" noWrap>{task.title || task._hid}</Text>
                        ))}
                    </Box>
                </>
            )}
        </AdminCard>
    );
}
