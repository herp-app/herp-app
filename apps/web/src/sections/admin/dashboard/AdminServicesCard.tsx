import type { IApp, IAppHealthStatus } from "herp-types";
import { useQueries, useQuery } from "@tanstack/react-query";
import Axios from "axios";
import { Box, Tooltip, Typography } from "@mui/material";
import Config from "../../../Config";
import { AdminCard, AdminMenuLink, EmptyLine, ListSkeleton, StatusDot } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";
import { APP_HEALTH_STALE_TIME, appHealthQueryKey } from "../apps/appQueries";
import { getHid } from "../../../utils/helper";

/**
 * @file The apps card of the admin dashboard: how many apps are healthy, with a dot per app. The
 * health probes share their query key with the app page and the apps table, so the global
 * `app:state` refresh updates this card too.
 */

interface IAppList { data: IApp[]; length: number }

const APPS_MENU = "Menu.61361807e9326b85feae18e2";

/**
 * Services & health — how many registered apps are online vs. offline, with a
 * compact per-service dot list. Each service is probed on demand
 * (`/apps/:id/health`); the header rolls the probes up into an "N/M healthy"
 * count. A cross-link opens the apps management area.
 */
export default function AdminServicesCard() {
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
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                        {settled < total
                            ? t("Checking $count apps…", { "$count": total })
                            : t("$count of $total healthy", { "$count": online, "$total": total })}
                    </Typography>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
                        {list.map((app, i) => {
                            const probe = probes[i];
                            const color = probe?.isLoading ? "warning.main" : probe?.data?.online ? "success.main" : "error.main";
                            const reason = !probe?.data?.online && probe?.data?.message ? probe.data.message : undefined;
                            return (
                                <Box key={String(app._hid)} sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
                                    <Tooltip title={reason ?? ""}><Box component="span" sx={{ display: "inline-flex" }}><StatusDot color={color} /></Box></Tooltip>
                                    <Typography variant="body2" noWrap>{app.label || app.name}</Typography>
                                    {app.version && <Typography variant="caption" color="text.secondary">{`v${app.version}`}</Typography>}
                                </Box>
                            );
                        })}
                    </Box>
                </>
            )}
        </AdminCard>
    );
}
