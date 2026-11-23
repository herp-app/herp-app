import type { IApp, IAppHealthStatus } from "herp-types";
import { useQueries, useQuery } from "@tanstack/react-query";
import Axios from "axios";
import { Box, Typography } from "@mui/material";
import { StatusChip } from "herp-ui";
import Config from "../../../Config";
import { AdminCard, AdminMenuLink, EmptyLine, ListSkeleton, StatusDot } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";
import { APP_HEALTH_STALE_TIME, appHealthQueryKey } from "../apps/shared/appQueries";
import { getHid } from "../../../utils/helper";

/**
 * @file The apps card of the admin dashboard: how many apps are reachable, with a dot per app (green
 * reachable, amber not reachable: the probe cannot tell a stopped app from a broken one), the counts
 * as tinted status chips like the workflow jobs card; the reason stands beside an app, or once beside
 * the chips when all share it (designer, 2026-11-19). The
 * health probes share their query key with the app page and the apps table, so the global
 * `app:state` refresh updates this card too.
 */

interface IAppList { data: IApp[]; length: number }

const APPS_MENU = "Menu.61361807e9326b85feae18e2";

/**
 * How many registered apps are online, with one dot per app. Each app is asked for its health
 * (`/apps/:id/health`), and the header counts the answers as "N/M reachable". A link opens the
 * apps list.
 */
export default function AdminAppsCard() {
    const t = useT();
    const { data: apps, isLoading } = useQuery<IAppList>(["/apps"], { staleTime: 60_000, retry: false, refetchOnWindowFocus: false });
    const list = apps?.data ?? [];

    // One liveness probe per app. useQueries keeps a stable hook shape while the
    // list is empty (loading).
    const probes = useQueries({
        queries: list.map((app) => ({
            queryKey: appHealthQueryKey(getHid(app._hid)),
            queryFn: async () => (await Axios.get<IAppHealthStatus>(`${Config.backend_uri}${appHealthQueryKey(getHid(app._hid))[0]}`, { withCredentials: true })).data,
            staleTime: APP_HEALTH_STALE_TIME,
            retry: false,
            refetchOnWindowFocus: false,
        })),
    });

    const online = probes.filter((p) => p.data?.online === true).length;
    // When every unreachable app gives the same reason, it is said once in the summary line.
    const reasons = probes.filter((p) => p.data && !p.data.online).map((p) => p.data?.message ?? "");
    const sharedReason = reasons.length > 1 && reasons.every((r) => r && r === reasons[0]) ? reasons[0] : undefined;
    const settled = probes.filter((p) => !p.isLoading).length;
    const total = list.length;

    return (
        <AdminCard
            title={t("Apps")}
            icon="lan"
            headerAction={<AdminMenuLink hid={APPS_MENU} label={t("Manage")} variant="caption" />}
        >
            {isLoading ? <ListSkeleton /> : total === 0 ? (
                <EmptyLine text="No apps registered." />
            ) : (
                <>
                    {/* Like the workflow jobs card: counts as tinted status chips, the shared reason once below. */}
                    {settled < total ? (
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t("Checking $count apps…", { "$count": total })}</Typography>
                    ) : (
                        <Box sx={{ display: "flex", gap: 1, mb: 1, flexWrap: "wrap", alignItems: "center" }}>
                            <StatusChip color={online ? "green" : "grey"} label={t("$count reachable", { "$count": online })} />
                            <StatusChip color={total - online ? "amber" : "grey"} label={t("$count not reachable", { "$count": total - online })} />
                            {sharedReason && <Typography variant="caption" color="text.secondary">{sharedReason}</Typography>}
                        </Box>
                    )}
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
                        {list.map((app, i) => {
                            const probe = probes[i];
                            // Reachable green; not reachable amber (attention, not an alarm red: the probe cannot tell a stopped app from a broken one).
                            const color = probe?.isLoading ? "var(--herp-color-divider)" : probe?.data?.online ? "var(--herp-color-success)" : "var(--herp-color-warning)";
                            const reason = !probe?.data?.online && probe?.data?.message && !sharedReason ? probe.data.message : undefined;
                            return (
                                <Box key={String(app._hid)} sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
                                    <StatusDot color={color} />
                                    <Typography variant="body2" noWrap sx={{ flexShrink: 0 }}>{app.label || app.name}</Typography>
                                    {app.version && <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>{`v${app.version}`}</Typography>}
                                    {/* Why it is not reachable, in the room beside it (no tooltip). */}
                                    {reason && <Typography variant="caption" color="text.secondary" noWrap sx={{ ml: "auto", minWidth: 0 }}>{reason}</Typography>}
                                </Box>
                            );
                        })}
                    </Box>
                </>
            )}
        </AdminCard>
    );
}
