import type { IMicroservice } from "herp-types";
import { useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Alert, Box, Card, CardContent, CardHeader, Chip, Divider, List, ListItem, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import PublishedWithChangesIcon from "@mui/icons-material/PublishedWithChanges";
import { Tooltip } from "@mui/material";
import Config from "../../../Config";
import T, { useT } from "../../../components/translation/Translation";

type LifecycleAction = "start" | "stop" | "restart" | "redeploy";

/** Colour the container status chip by its lifecycle state. */
const statusColor = (status?: string): "success" | "warning" | "error" | "default" => {
    switch (status) {
        case "running": return "success";
        case "restarting": return "warning";
        case "exited":
        case "dead": return "error";
        default: return "default";
    }
};

/**
 * Container lifecycle controls for a core-managed service. Only rendered when `service.managed` is
 * true; external / dev self-registered services have no container the core owns.
 */
export default function ServiceManageContainer({ service, onChanged }: { service: IMicroservice; onChanged: () => void }) {
    const t = useT();
    const [pending, setPending] = useState<LifecycleAction>();
    const [error, setError] = useState<string>();

    // Poll the live docker state so a crashed container is reflected, not the last persisted status.
    const { data: live, refetch } = useQuery<{ state: string }>(
        [`/services/${service._hid.toString()}/container`],
        { refetchInterval: 5000, refetchOnWindowFocus: false, retry: false },
    );
    const containerState = live?.state ?? service.containerStatus;

    const run = async (action: LifecycleAction) => {
        setPending(action);
        setError(undefined);
        try {
            await Axios.post(`${Config.backend_uri}/services/${service._hid.toString()}/${action}`);
            onChanged();
            refetch();
        } catch (e) {
            const message = Axios.isAxiosError(e)
                ? (e.response?.data as { message?: string })?.message ?? e.message
                : e instanceof Error ? e.message : "Container action failed";
            setError(message);
        } finally {
            setPending(undefined);
        }
    };

    const running = containerState === "running";
    const busy = pending !== undefined;

    return (
        <Card>
            <CardHeader
                title={<T>Container</T>}
                titleTypographyProps={{ variant: "h4", component: "h2" }}
            />
            <CardContent>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                <List>
                    <ListItem sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}>
                        <Typography variant="body2" color="text.secondary"><T>Status</T></Typography>
                        <Chip size="small" color={statusColor(containerState)} label={containerState ?? t("unknown")} />
                    </ListItem>
                    <Divider />
                    {service.image && (
                        <>
                            <ListItem sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}>
                                <Typography variant="body2" color="text.secondary"><T>Image</T></Typography>
                                <Typography variant="body2">{service.image}</Typography>
                            </ListItem>
                            <Divider />
                        </>
                    )}
                </List>

                <Box sx={{ display: "flex", gap: 1, mt: 2, flexWrap: "wrap" }}>
                    <LoadingButton
                        variant="outlined"
                        size="small"
                        startIcon={<PlayArrowIcon />}
                        loading={pending === "start"}
                        disabled={busy || running}
                        onClick={() => run("start")}
                    >
                        {t("Start")}
                    </LoadingButton>
                    <LoadingButton
                        variant="outlined"
                        size="small"
                        color="warning"
                        startIcon={<StopIcon />}
                        loading={pending === "stop"}
                        disabled={busy || !running}
                        onClick={() => run("stop")}
                    >
                        {t("Stop")}
                    </LoadingButton>
                    <LoadingButton
                        variant="outlined"
                        size="small"
                        startIcon={<RestartAltIcon />}
                        loading={pending === "restart"}
                        disabled={busy}
                        onClick={() => run("restart")}
                    >
                        {t("Restart")}
                    </LoadingButton>
                    {/* The developer loop: a restart keeps the container's image bytes, a redeploy
                        recreates the container from the image as it is on this host — which is how
                        a rebuild under the same version becomes visible at all. */}
                    <Tooltip title={<T>Recreate the container from the image on this host — how a rebuild under the same version goes live</T>}>
                        <span>
                            <LoadingButton
                                variant="outlined"
                                size="small"
                                startIcon={<PublishedWithChangesIcon />}
                                loading={pending === "redeploy"}
                                disabled={busy}
                                onClick={() => run("redeploy")}
                            >
                                {t("Redeploy")}
                            </LoadingButton>
                        </span>
                    </Tooltip>
                </Box>
            </CardContent>
        </Card>
    );
}
