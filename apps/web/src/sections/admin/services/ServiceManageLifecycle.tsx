import type { IMicroservice } from "herp-types";
import { useEffect, useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import {
    Alert, Box, Button, Card, CardContent, CardHeader, Chip,
    Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
    Divider, List, ListItem, Tooltip, Typography,
} from "@mui/material";
import { LoadingButton } from "@mui/lab";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import PublishedWithChangesIcon from "@mui/icons-material/PublishedWithChanges";
import ReplayIcon from "@mui/icons-material/Replay";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import Config from "../../../Config";
import T, { useT } from "../../../components/translation/Translation";
import ServiceInstallProgress from "./ServiceInstallProgress";

type LifecycleAction = "start" | "stop" | "restart" | "redeploy";

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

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
 * Everything that acts on the service as a whole, in one card: the container the core runs
 * (managed only), drift repair for what was delivered, and the way out. These are rare actions —
 * each one explains itself in a tooltip and, where it is destructive, in its confirm dialog; a
 * card per action buried the page in prose.
 *
 * For a service the core does not run the container half simply is not there: what remains is
 * repair and removal, which exist for every service.
 */
export default function ServiceManageLifecycle({ service, onChanged }: { service: IMicroservice; onChanged: () => void }) {
    const t = useT();
    const serviceId = service._hid.toString();

    // Container half — polled only for managed services, so a crashed container is reflected,
    // not the last persisted status.
    const [pendingAction, setPendingAction] = useState<LifecycleAction>();
    const { data: live, refetch } = useQuery<{ state: string }>(
        [`/services/${serviceId}/container`],
        { enabled: Boolean(service.managed), refetchInterval: 5000, refetchOnWindowFocus: false, retry: false },
    );
    const containerState = live?.state ?? service.containerStatus;

    // Drift repair.
    const [reapplying, setReapplying] = useState(false);
    const [reapplied, setReapplied] = useState(false);

    // The way out.
    const [confirming, setConfirming] = useState<"uninstall" | "remove">();
    const [uninstalling, setUninstalling] = useState(false);
    const [runSince, setRunSince] = useState<number>();
    const [removed, setRemoved] = useState(false);

    const [error, setError] = useState<string>();

    // The run document is shared by install, update and uninstall — one per service, last writer
    // wins. The fence only bounds the PAST, so once our uninstall succeeded and the page flipped,
    // a later install's run would sail right through it and render its log in this card. The
    // moment the service shows uninstalled, the uninstall run has told its story: drop the fence,
    // and nothing newer ever belongs to this card again.
    useEffect(() => {
        if (!service.installed) {
            setRunSince(undefined);
        }
    }, [service.installed]);

    const runContainerAction = async (action: LifecycleAction) => {
        setPendingAction(action);
        setError(undefined);
        try {
            await Axios.post(`${Config.backend_uri}/services/${serviceId}/${action}`);
            onChanged();
            refetch();
        } catch (e) {
            setError(messageOf(e, "Container action failed"));
        } finally {
            setPendingAction(undefined);
        }
    };

    const reapply = async () => {
        setReapplying(true);
        setReapplied(false);
        setError(undefined);
        try {
            await Axios.post(`${Config.backend_uri}/services/${serviceId}/reapply-configuration`);
            setReapplied(true);
        } catch (e) {
            setError(messageOf(e, "Reapply failed"));
        } finally {
            setReapplying(false);
        }
    };

    const uninstall = async () => {
        setConfirming(undefined);
        setUninstalling(true);
        setRunSince(Date.now());
        setError(undefined);
        try {
            await Axios.post(`${Config.backend_uri}/services/${serviceId}/uninstall`);
            onChanged();
        } catch (e) {
            setError(messageOf(e, "Uninstall failed"));
            // A request refused before the run ever started (guards, a concurrent update) has no
            // run newer than the fence — the progress would spin forever under the error. The
            // alert carries the reason; the fence goes.
            setRunSince(undefined);
        } finally {
            setUninstalling(false);
        }
    };

    const remove = async () => {
        setConfirming(undefined);
        setError(undefined);
        try {
            await Axios.delete(`${Config.backend_uri}/services/${serviceId}`);
            setRemoved(true);
        } catch (e) {
            setError(messageOf(e, "Remove failed"));
        }
    };

    const running = containerState === "running";
    const containerBusy = pendingAction !== undefined;

    return (
        <Card>
            <CardHeader
                title={<T>Lifecycle</T>}
                titleTypographyProps={{ variant: "h4", component: "h2" }}
            />
            <CardContent>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {reapplied && <Alert severity="success" sx={{ mb: 2 }}>{t("The delivered configuration was re-applied.")}</Alert>}
                {removed && <Alert severity="success" sx={{ mb: 2 }}>{t("The service was removed from the list.")}</Alert>}

                {service.managed && (
                    <>
                        <List>
                            <ListItem sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}>
                                <Typography variant="body2" color="text.secondary"><T>Container</T></Typography>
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
                                loading={pendingAction === "start"}
                                disabled={containerBusy || running}
                                onClick={() => runContainerAction("start")}
                            >
                                {t("Start")}
                            </LoadingButton>
                            <LoadingButton
                                variant="outlined"
                                size="small"
                                color="warning"
                                startIcon={<StopIcon />}
                                loading={pendingAction === "stop"}
                                disabled={containerBusy || !running}
                                onClick={() => runContainerAction("stop")}
                            >
                                {t("Stop")}
                            </LoadingButton>
                            <LoadingButton
                                variant="outlined"
                                size="small"
                                startIcon={<RestartAltIcon />}
                                loading={pendingAction === "restart"}
                                disabled={containerBusy}
                                onClick={() => runContainerAction("restart")}
                            >
                                {t("Restart")}
                            </LoadingButton>
                            {/* The developer loop: a restart keeps the container's image bytes, a
                                redeploy recreates the container from the image as it is on this
                                host — how a rebuild under the same version becomes visible at all. */}
                            <Tooltip title={<T>Recreate the container from the image on this host — how a rebuild under the same version goes live</T>}>
                                <span>
                                    <LoadingButton
                                        variant="outlined"
                                        size="small"
                                        startIcon={<PublishedWithChangesIcon />}
                                        loading={pendingAction === "redeploy"}
                                        disabled={containerBusy}
                                        onClick={() => runContainerAction("redeploy")}
                                    >
                                        {t("Redeploy")}
                                    </LoadingButton>
                                </span>
                            </Tooltip>
                        </Box>

                        <Divider sx={{ my: 2 }} />
                    </>
                )}

                <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                    {service.installed && (
                        <Tooltip title={<T>Puts back what this service delivered, exactly as it was approved — the way back after a local edit went sideways. A changed package is refused; new content goes through an update.</T>}>
                            <span>
                                <LoadingButton
                                    variant="outlined"
                                    size="small"
                                    startIcon={<ReplayIcon />}
                                    loading={reapplying}
                                    onClick={reapply}
                                >
                                    {t("Reapply configuration")}
                                </LoadingButton>
                            </span>
                        </Tooltip>
                    )}

                    {service.installed ? (
                        <Tooltip title={<T>Removes the container, the handed-over credentials, the service user with its role and every api key. The delivered configuration, its migrations and all data stay — and so does this record, ready for a reinstall.</T>}>
                            <span>
                                <LoadingButton
                                    variant="outlined"
                                    color="error"
                                    size="small"
                                    startIcon={<DeleteOutlineIcon />}
                                    loading={uninstalling}
                                    onClick={() => setConfirming("uninstall")}
                                >
                                    {t("Uninstall service")}
                                </LoadingButton>
                            </span>
                        </Tooltip>
                    ) : (
                        <Tooltip title={<T>This service is not installed. Removing takes its record out of the list; adding it again later starts from scratch.</T>}>
                            <span>
                                <Button
                                    variant="outlined"
                                    color="error"
                                    size="small"
                                    startIcon={<DeleteOutlineIcon />}
                                    disabled={removed}
                                    onClick={() => setConfirming("remove")}
                                >
                                    {t("Remove service")}
                                </Button>
                            </span>
                        </Tooltip>
                    )}
                </Box>

                {(uninstalling || runSince !== undefined) && (
                    <Box sx={{ mt: 2 }}>
                        <ServiceInstallProgress serviceId={serviceId} since={runSince} placeholder={t("Uninstalling…")} />
                    </Box>
                )}

                <Dialog open={confirming !== undefined} onClose={() => setConfirming(undefined)}>
                    <DialogTitle>
                        {confirming === "uninstall" ? t("Uninstall this service?") : t("Remove this service?")}
                    </DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            {confirming === "uninstall"
                                ? t("Container, credentials, user, role and api keys are removed. Configuration, migrations and data stay. Workflows using this service's nodes will fail until it is installed again.")
                                : service.managed
                                    ? t("The record disappears from the services list. Nothing else is touched.")
                                    : t("The record disappears from the services list. Nothing else is touched — but registration is open: an external service whose process keeps running will register itself right back. Stop the process first.")}
                        </DialogContentText>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setConfirming(undefined)}>{t("Cancel")}</Button>
                        <Button
                            variant="contained"
                            color="error"
                            onClick={() => (confirming === "uninstall" ? uninstall() : remove())}
                        >
                            {confirming === "uninstall" ? t("Uninstall") : t("Remove")}
                        </Button>
                    </DialogActions>
                </Dialog>
            </CardContent>
        </Card>
    );
}
