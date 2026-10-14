import type { IListResponse, ISystemLogMessage } from "herp-types";
import { useQuery } from "@tanstack/react-query";
import { Box, Typography } from "@mui/material";
import { AdminCard, AdminMenuLink, EmptyLine, ListSkeleton, StatusDot } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";
import ToggleableDate from "../../../components/dates/ToggleableDate";

/** The api-served "System" menu's "Logs" child (admin route → LogViewer). */
const SYSTEM_LOGS_MENU = "Menu.67d0a1b2c3e4f5a6b7c8d901";

const VARIANT_COLOR: Record<string, string> = {
    error: "error.main",
    warning: "warning.main",
    info: "info.main",
    success: "success.main",
    log: "text.disabled",
};

/**
 * Latest server log messages — a short, unfiltered tail (like the home
 * dashboard's short lists), each with a severity dot and relative time. "View
 * all" opens the full log viewer.
 */
export default function AdminLatestLogsCard() {
    const t = useT();
    const { data, isLoading } = useQuery<IListResponse<ISystemLogMessage>>(
        ["/system-log-messages", "source=server", "lines=6"],
        { staleTime: 20_000, retry: false, refetchOnWindowFocus: false },
    );
    const logs = data?.data ?? [];

    return (
        <AdminCard
            title={t("Latest logs")}
            icon="receipt_long"
            collapsible
            headerAction={<AdminMenuLink hid={SYSTEM_LOGS_MENU} label={t("View all")} variant="caption" />}
        >
            {isLoading ? <ListSkeleton /> : logs.length === 0 ? (
                <EmptyLine text="No recent log messages." />
            ) : (
                <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
                    {logs.map((log) => {
                        const date = new Date(log.timestamp);
                        const validDate = !Number.isNaN(date.getTime());
                        return (
                            <Box key={log.id} sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
                                <StatusDot color={VARIANT_COLOR[log.variant] ?? "text.disabled"} />
                                <Typography variant="body2" noWrap sx={{ flexGrow: 1, minWidth: 0 }}>{log.message}</Typography>
                                {validDate && (
                                    <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
                                        <ToggleableDate date={date} storageKey="admin-latest-logs" defaultMode="relative" />
                                    </Typography>
                                )}
                            </Box>
                        );
                    })}
                </Box>
            )}
        </AdminCard>
    );
}
