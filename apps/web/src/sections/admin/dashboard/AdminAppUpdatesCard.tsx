import type { IApp } from "herp-types";
import { useQuery } from "@tanstack/react-query";
import { Box, Typography } from "@mui/material";
import { StatusChip } from "herp-ui";
import { AdminCard, AdminMenuLink, EmptyLine, ListSkeleton } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";
import { APP_UPDATES_QUERY_KEY } from "../apps/shared/appQueries";

/**
 * @file The admin dashboard card of pending app updates. It reads the pending updates under the
 * shared key APP_UPDATES_QUERY_KEY, so the global `app:state` refresh reaches it too.
 */

interface IAppUpdates { updates: Array<{ appHid: string; version: string }>; checkedAt: number }
interface IAppList { data: IApp[] }

const APPS_MENU = "Menu.61361807e9326b85feae18e2";

/**
 * App updates — how many registered apps have a newer version waiting, with the
 * per-app target version. The count is the overview; the short list names which.
 */
export default function AdminAppUpdatesCard() {
    const t = useT();
    const { data, isLoading } = useQuery<IAppUpdates>(APP_UPDATES_QUERY_KEY, { staleTime: 120_000, retry: false, refetchOnWindowFocus: false });
    const { data: apps } = useQuery<IAppList>(["/apps"], { staleTime: 60_000, retry: false, refetchOnWindowFocus: false });
    const labelOf = (hid: string) => apps?.data.find((a) => String(a._hid) === hid)?.label ?? hid;

    const updates = data?.updates ?? [];

    return (
        <AdminCard
            title={t("App updates")}
            icon="system_update_alt"
            headerAction={<AdminMenuLink hid={APPS_MENU} label={t("Manage")} variant="caption" />}
        >
            {isLoading ? <ListSkeleton rows={2} /> : updates.length === 0 ? (
                <EmptyLine text="All apps are up to date." />
            ) : (
                <>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                        {t("$count updates available", { "$count": updates.length })}
                    </Typography>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
                        {updates.map((u) => (
                            <Box key={u.appHid} sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
                                <Typography variant="body2" noWrap sx={{ flexGrow: 1, minWidth: 0 }}>{labelOf(u.appHid)}</Typography>
                                <StatusChip color="amber" label={u.version} />
                            </Box>
                        ))}
                    </Box>
                </>
            )}
        </AdminCard>
    );
}
