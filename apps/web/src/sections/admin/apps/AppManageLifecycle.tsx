import type { IApp } from "herp-types";
import type { PortsResponse } from "./AppManagePorts";
import { useMemo, useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import {
    Alert, Box, Button, Card, CardContent, CardHeader, Chip,
    Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
    Divider, List, ListItem, Stack, Tooltip, Typography,
} from "@mui/material";
import { LoadingButton } from "@mui/lab";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import PublishedWithChangesIcon from "@mui/icons-material/PublishedWithChanges";
import ReplayIcon from "@mui/icons-material/Replay";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import SettingsEthernetIcon from "@mui/icons-material/SettingsEthernet";
import PublicIcon from "@mui/icons-material/Public";
import Config from "../../../Config";
import T, { useT } from "../../../components/translation/Translation";
import { Modal } from "../../../app/modal/Modal";
import AppInstallProgress from "./AppInstallProgress";
import AppManagePorts, { formatPort } from "./AppManagePorts";
import { appContainerQueryKey, portsQueryKey } from "./appQueries";
import AppManagePublicApi from "./AppManagePublicApi";
import AppManageSidecars from "./AppManageSidecars";
import { failedSidecarLabels, optionalSidecars, runningSidecarLabels, sidecarChoicePending } from "./appSidecars";
import { getHid } from "../../../utils/helper";
import Icon from "../../../ui/Icon";

/**
 * @file The lifecycle card of an app's manage page: the container the core runs (state, ports,
 * sidecars, start, stop, restart, redeploy), the public api herp Cloud reaches the app under, drift
 * repair, and uninstall or removal. The sidecars line names the sidecar containers that run on this
 * host (the record). Start, stop and restart act on them too. An optional sidecar that did not start
 * is named apart, the reason is in the system log. When the stored choice differs from them, it says
 * that the next redeploy applies it. A button opens the dialog to change the choice of optional ones.
 */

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
 * Everything that acts on the app as a whole, in one card: the container the core runs
 * (managed only), drift repair for what was delivered, and the way out. These are rare actions —
 * each one explains itself in a tooltip and, where it is destructive, in its confirm dialog; a
 * card per action buried the page in prose.
 *
 * For an app the core does not run the container half simply is not there: what remains is
 * repair and removal, which exist for every app.
 */
export default function AppManageLifecycle({ app, onChanged }: { app: IApp; onChanged: () => void }) {
    const t = useT();
    const appId = getHid(app._hid);

    // Container half — polled only for managed apps, so a crashed container is reflected,
    // not the last persisted status.
    const [pendingAction, setPendingAction] = useState<LifecycleAction>();
    const { data: live, refetch } = useQuery<{ state: string }>(
        appContainerQueryKey(appId),
        {
            enabled: Boolean(app.managed),
            // A background tab has nobody watching the state — stop polling until it is visible again.
            refetchInterval: () => (document.visibilityState === "visible" ? 5000 : false),
            refetchOnWindowFocus: false,
            retry: false,
        },
    );
    const containerState = live?.state ?? app.containerStatus;

    // Ports belong to the container, so they are read and edited where the container is: the
    // mapping as a line among container and image, the editing behind the button next to redeploy
    // — which is what a changed mapping needs to take effect.
    const [portsOpen, setPortsOpen] = useState(false);
    const { data: ports } = useQuery<PortsResponse>(
        portsQueryKey(appId),
        { enabled: Boolean(app.managed), refetchOnWindowFocus: false, retry: false },
    );
    const published = ports?.published ?? [];

    // The sidecar containers that run on this host, from the record. The stored choice changes in
    // its own dialog and, like a port, is applied by the next redeploy. Until then the card says so.
    const [sidecarsOpen, setSidecarsOpen] = useState(false);
    const runningSidecars = useMemo(
        () => runningSidecarLabels(app.sidecars, app.sidecarContainers),
        [app.sidecars, app.sidecarContainers],
    );
    const failedSidecars = useMemo(
        () => failedSidecarLabels(app.sidecars, app.sidecarContainers),
        [app.sidecars, app.sidecarContainers],
    );
    const choicePending = useMemo(
        // An app that is not installed runs nothing, so there is no choice waiting for it.
        () => Boolean(app.installed) && sidecarChoicePending(app.sidecars, app.sidecarsEnabled, app.sidecarContainers),
        [app.installed, app.sidecars, app.sidecarsEnabled, app.sidecarContainers],
    );
    const canChooseSidecars = Boolean(app.installed) && optionalSidecars(app.sidecars).length > 0;

    // The public api the install review granted; any app may have one, managed or not.
    const [publicApiOpen, setPublicApiOpen] = useState(false);

    // Drift repair.
    const [reapplying, setReapplying] = useState(false);
    const [reapplied, setReapplied] = useState(false);

    // The way out. The run itself lives in a modal — a process with a log deserves the window the
    // install and update flows already give it, not a corner of a card.
    const [confirming, setConfirming] = useState<"uninstall" | "remove">();
    const [uninstallOpen, setUninstallOpen] = useState(false);
    const [uninstalling, setUninstalling] = useState(false);
    const [uninstallDone, setUninstallDone] = useState(false);
    const [uninstallError, setUninstallError] = useState<string>();
    const [runSince, setRunSince] = useState<number>();
    const [removed, setRemoved] = useState(false);

    const [error, setError] = useState<string>();

    const runContainerAction = async (action: LifecycleAction) => {
        setPendingAction(action);
        setError(undefined);
        try {
            await Axios.post(`${Config.backend_uri}/apps/${appId}/${action}`);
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
            await Axios.post(`${Config.backend_uri}/apps/${appId}/reapply-configuration`);
            setReapplied(true);
        } catch (e) {
            setError(messageOf(e, "Reapply failed"));
        } finally {
            setReapplying(false);
        }
    };

    const uninstall = async () => {
        setConfirming(undefined);
        setUninstallOpen(true);
        setUninstalling(true);
        setUninstallDone(false);
        setUninstallError(undefined);
        setRunSince(Date.now());
        try {
            await Axios.post(`${Config.backend_uri}/apps/${appId}/uninstall`);
            setUninstallDone(true);
            onChanged();
        } catch (e) {
            setUninstallError(messageOf(e, "Uninstall failed"));
            // A request refused before the run ever started (guards, a concurrent update) has no
            // run newer than the fence — the progress would spin forever under the error. The
            // alert carries the reason; the fence goes.
            setRunSince(undefined);
        } finally {
            setUninstalling(false);
        }
    };

    // Closing drops the fence with the modal: the run document is shared by install, update and
    // uninstall — one per app, last writer wins — and a later install's run would otherwise
    // sail right through the fence and render its log as this uninstall's.
    const closeUninstall = () => {
        setUninstallOpen(false);
        setRunSince(undefined);
        setUninstallError(undefined);
    };

    const remove = async () => {
        setConfirming(undefined);
        setError(undefined);
        try {
            await Axios.delete(`${Config.backend_uri}/apps/${appId}`);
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
                {removed && <Alert severity="success" sx={{ mb: 2 }}>{t("The app was removed from the list.")}</Alert>}

                {app.managed && (
                    <>
                        <List>
                            <ListItem sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}>
                                <Typography variant="body2" color="text.secondary"><T>Container</T></Typography>
                                <Chip size="small" color={statusColor(containerState)} label={containerState ?? t("unknown")} />
                            </ListItem>
                            <Divider />
                            {app.image && (
                                <>
                                    <ListItem sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}>
                                        <Typography variant="body2" color="text.secondary"><T>Image</T></Typography>
                                        <Typography variant="body2">{app.image}</Typography>
                                    </ListItem>
                                    <Divider />
                                </>
                            )}
                            {/* No mapping, no line: an empty "Ports" row reads as a setting
                                somebody forgot to fill in. */}
                            {published.length > 0 && (
                                <>
                                    <ListItem sx={{ display: "flex", justifyContent: "space-between", py: 0.5, gap: 2 }}>
                                        <Typography variant="body2" color="text.secondary"><T>Ports</T></Typography>
                                        <Box sx={{ textAlign: "right" }}>
                                            {published.map((port) => (
                                                <Typography key={`${port.container}/${port.protocol ?? "tcp"}`} variant="body2">
                                                    {formatPort(port)}
                                                </Typography>
                                            ))}
                                        </Box>
                                    </ListItem>
                                    <Divider />
                                </>
                            )}
                            {Boolean(app.sidecars?.length) && (
                                <>
                                    <ListItem sx={{ display: "flex", justifyContent: "space-between", py: 0.5, gap: 2 }}>
                                        <Typography variant="body2" color="text.secondary"><T>Sidecars</T></Typography>
                                        <Stack alignItems="flex-end">
                                            <Typography variant="body2">
                                                {runningSidecars.length ? runningSidecars.join(", ") : t("None runs")}
                                            </Typography>
                                            {failedSidecars.length > 0 && (
                                                <Typography variant="caption" color="warning.main">
                                                    {t("Did not start: $sidecars. See the system log.", { $sidecars: failedSidecars.join(", ") })}
                                                </Typography>
                                            )}
                                            {choicePending && (
                                                <Typography variant="caption" color="text.secondary">
                                                    {t("A changed choice takes effect at the next redeploy.")}
                                                </Typography>
                                            )}
                                        </Stack>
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
                            {/* Only for an app that asks for a port at all — there is nothing to
                                manage for one that never wanted to be reachable from outside. */}
                            {Boolean(ports?.ingress?.length) && (
                                <Tooltip title={<T>Map the ports this app asks for onto host ports. A changed mapping is bound when the container is next created.</T>}>
                                    <span>
                                        <Button
                                            variant="outlined"
                                            size="small"
                                            startIcon={<SettingsEthernetIcon />}
                                            disabled={containerBusy}
                                            onClick={() => setPortsOpen(true)}
                                        >
                                            {t("Manage ports")}
                                        </Button>
                                    </span>
                                </Tooltip>
                            )}
                            {canChooseSidecars && (
                                <Tooltip title={<T>Choose which optional sidecars run. A new choice takes effect when the container is next created.</T>}>
                                    <span>
                                        <Button
                                            variant="outlined"
                                            size="small"
                                            startIcon={<Icon>hub</Icon>}
                                            disabled={containerBusy}
                                            onClick={() => setSidecarsOpen(true)}
                                        >
                                            {t("Choose sidecars")}
                                        </Button>
                                    </span>
                                </Tooltip>
                            )}
                        </Box>

                        <AppManagePorts
                            app={app}
                            open={portsOpen}
                            onClose={() => setPortsOpen(false)}
                            onRedeploy={() => runContainerAction("redeploy")}
                        />

                        <AppManageSidecars
                            app={app}
                            open={sidecarsOpen}
                            onClose={() => setSidecarsOpen(false)}
                            onChanged={onChanged}
                            onRedeploy={() => runContainerAction("redeploy")}
                        />

                        <Divider sx={{ my: 2 }} />
                    </>
                )}

                {/* Only for an app that holds a prefix: granting a public api is the install or
                    update review's, so there is nothing to change for one that never got one. */}
                {app.installed && app.publicApiPrefix && (
                    <>
                        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2 }}>
                            <Box>
                                <Typography variant="body2" color="text.secondary"><T>Public API</T></Typography>
                                <Typography variant="body2">/{app.publicApiPrefix}</Typography>
                            </Box>
                            <Tooltip title={<T>herp Cloud reaches this app's api under this prefix. Move it to another one, or take the public api away.</T>}>
                                <span>
                                    <Button
                                        variant="outlined"
                                        size="small"
                                        startIcon={<PublicIcon />}
                                        onClick={() => setPublicApiOpen(true)}
                                    >
                                        {t("Change public API")}
                                    </Button>
                                </span>
                            </Tooltip>
                        </Box>
                        <AppManagePublicApi
                            app={app}
                            open={publicApiOpen}
                            onClose={() => setPublicApiOpen(false)}
                            onChanged={onChanged}
                        />
                        <Divider sx={{ my: 2 }} />
                    </>
                )}

                <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                    {app.installed && (
                        <Tooltip title={<T>Puts back what this app delivered, exactly as it was approved — the way back after a local edit went sideways. A changed package is refused; new content goes through an update.</T>}>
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

                    {app.installed ? (
                        <Tooltip title={<T>Removes the container, the handed-over credentials, the app user with its role and every api key. The delivered configuration, its migrations and all data stay — and so does this record, ready for a reinstall.</T>}>
                            <span>
                                <LoadingButton
                                    variant="outlined"
                                    color="error"
                                    size="small"
                                    startIcon={<DeleteOutlineIcon />}
                                    loading={uninstalling}
                                    onClick={() => setConfirming("uninstall")}
                                >
                                    {t("Uninstall app")}
                                </LoadingButton>
                            </span>
                        </Tooltip>
                    ) : (
                        <Tooltip title={<T>This app is not installed. Removing takes its record out of the list; adding it again later starts from scratch.</T>}>
                            <span>
                                <Button
                                    variant="outlined"
                                    color="error"
                                    size="small"
                                    startIcon={<DeleteOutlineIcon />}
                                    disabled={removed}
                                    onClick={() => setConfirming("remove")}
                                >
                                    {t("Remove app")}
                                </Button>
                            </span>
                        </Tooltip>
                    )}
                </Box>

                {/* The running uninstall, in the same kind of window install and update get. No
                    backdrop close, and while it runs canClose vetoes X, Escape and crumbs too —
                    the dialog is the window onto a process that must not lose its watcher. */}
                <Modal
                    open={uninstallOpen}
                    label={t("Uninstall app")}
                    size="md"
                    onClose={closeUninstall}
                    closeOnBackdrop={false}
                    canClose={() => !uninstalling}
                    showApply={false}
                >
                    <Box sx={{ p: 2 }}>
                        <AppInstallProgress appId={appId} since={runSince} placeholder={t("Uninstalling…")} />

                        {!uninstalling && uninstallError && (
                            <Alert severity="error" sx={{ mt: 2 }}>{uninstallError}</Alert>
                        )}
                        {!uninstalling && uninstallDone && (
                            <Alert severity="success" sx={{ mt: 2 }}>
                                {t("The app was uninstalled. Its record stays in the list, ready for a reinstall.")}
                            </Alert>
                        )}
                        {!uninstalling && (
                            <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 2 }}>
                                <Button variant="contained" onClick={closeUninstall}>{t("Close")}</Button>
                            </Box>
                        )}
                    </Box>
                </Modal>

                <Dialog open={confirming !== undefined} onClose={() => setConfirming(undefined)}>
                    <DialogTitle>
                        {confirming === "uninstall" ? t("Uninstall this app?") : t("Remove this app?")}
                    </DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            {confirming === "uninstall"
                                ? t("Container, credentials, user, role and api keys are removed. Configuration, migrations and data stay. Workflows using this app's nodes will fail until it is installed again.")
                                : app.managed
                                    ? t("The record disappears from the apps list. Nothing else is touched.")
                                    : t("The record disappears from the apps list. Nothing else is touched — but registration is open: an external app whose process keeps running will register itself right back. Stop the process first.")}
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
