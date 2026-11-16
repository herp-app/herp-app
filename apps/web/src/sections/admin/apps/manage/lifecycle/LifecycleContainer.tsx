import type { IApp } from "herp-types";
import type { ReactNode } from "react";
import type { SvgIconComponent } from "@mui/icons-material";
import type { PortsResponse } from "./AppManagePorts";
import { useCallback, useMemo, useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Box, Button, Chip, Divider, List, ListItem, Stack, Tooltip, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import PublishedWithChangesIcon from "@mui/icons-material/PublishedWithChanges";
import SettingsEthernetIcon from "@mui/icons-material/SettingsEthernet";
import Config from "../../../../../Config";
import T, { useT } from "../../../../../components/translation/Translation";
import Icon from "../../../../../ui/Icon";
import { getHid } from "../../../../../utils/helper";
import { messageOf } from "../../shared/appErrors";
import { APP_CONTAINER_POLL_INTERVAL, appContainerQueryKey, portsQueryKey } from "../../shared/appQueries";
import { failedSidecarLabels, optionalSidecars, runningSidecarLabels, sidecarChoicePending } from "../../shared/appSidecars";
import AppManagePorts, { formatPort } from "./AppManagePorts";
import AppManageSidecars from "./AppManageSidecars";

/**
 * @file The container part of the lifecycle card, for an app the core runs: the state of the
 * container, its image, ports and sidecars, the buttons start, stop, restart and redeploy, and
 * the dialogs for the ports and the choice of sidecars.
 */

type ContainerAction = "start" | "stop" | "restart" | "redeploy";

interface IContainerActionButton {
    action: ContainerAction;
    label: string;
    icon: SvgIconComponent;
    color?: "warning";
    tooltip?: string;
    /** Whether the action fits the state of the container. Without it the action always fits. */
    fits?: (running: boolean) => boolean;
}

/**
 * The four buttons, in the order of the card. A restart keeps the container, a redeploy creates
 * it anew from the image on this host. A developer needs the redeploy to see a new build under
 * the same version.
 */
const CONTAINER_ACTIONS: Array<IContainerActionButton> = [
    { action: "start", label: "Start", icon: PlayArrowIcon, fits: (running) => !running },
    { action: "stop", label: "Stop", icon: StopIcon, color: "warning", fits: (running) => running },
    { action: "restart", label: "Restart", icon: RestartAltIcon },
    {
        action: "redeploy",
        label: "Redeploy",
        icon: PublishedWithChangesIcon,
        tooltip: "Recreate the container from the image on this host — how a rebuild under the same version goes live",
    },
];

/** The color of the state chip of the container. */
const statusColor = (status?: string): "success" | "warning" | "error" | "default" => {
    switch (status) {
        case "running": return "success";
        case "restarting": return "warning";
        case "exited":
        case "dead": return "error";
        default: return "default";
    }
};

/** One line of the state list: a label on the left, the value on the right, a divider below. */
function StateRow({ label, gap, children }: { label: string; gap?: number; children: ReactNode }) {
    return (
        <>
            <ListItem sx={{ display: "flex", justifyContent: "space-between", py: 0.5, gap }}>
                <Typography variant="body2" color="text.secondary"><T>{label}</T></Typography>
                {children}
            </ListItem>
            <Divider />
        </>
    );
}

export default function LifecycleContainer({ app, onChanged, onError }: {
    app: IApp;
    /** Loads the app record again. */
    onChanged: () => void;
    /** Shows the reason of a failed action in the card, or clears it with undefined. */
    onError: (message: string | undefined) => void;
}) {
    const t = useT();
    const appId = getHid(app._hid);

    // The state is polled, so a container that crashed shows up. The record only has the state
    // of the last change.
    const [pendingAction, setPendingAction] = useState<ContainerAction>();
    const { data: live, refetch } = useQuery<{ state: string }>(
        appContainerQueryKey(appId),
        {
            // Nobody watches a tab in the background, so the polling stops until it is visible again.
            refetchInterval: () => (document.visibilityState === "visible" ? APP_CONTAINER_POLL_INTERVAL : false),
            refetchOnWindowFocus: false,
            retry: false,
        },
    );
    const containerState = live?.state ?? app.containerStatus;
    const running = containerState === "running";
    const busy = pendingAction !== undefined;

    // The same cache entry as the ports dialog reads, so a save there updates the line here.
    const [portsOpen, setPortsOpen] = useState(false);
    const { data: ports } = useQuery<PortsResponse>(
        portsQueryKey(appId),
        { refetchOnWindowFocus: false, retry: false },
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

    const runAction = useCallback(async (action: ContainerAction) => {
        setPendingAction(action);
        onError(undefined);
        try {
            await Axios.post(`${Config.backend_uri}/apps/${appId}/${action}`);
            onChanged();
            refetch();
        } catch (e) {
            onError(messageOf(e, "Container action failed"));
        } finally {
            setPendingAction(undefined);
        }
    }, [appId, onChanged, onError, refetch]);

    // The dialogs redeploy through the card, so the run shows up in its state.
    const redeploy = useCallback(() => runAction("redeploy"), [runAction]);
    const closePorts = useCallback(() => setPortsOpen(false), []);
    const closeSidecars = useCallback(() => setSidecarsOpen(false), []);

    return (
        <>
            <List>
                <StateRow label="Container">
                    <Chip size="small" color={statusColor(containerState)} label={containerState ?? t("unknown")} />
                </StateRow>
                {app.image && (
                    <StateRow label="Image">
                        <Typography variant="body2">{app.image}</Typography>
                    </StateRow>
                )}
                {/* Without a mapping there is no line. */}
                {published.length > 0 && (
                    <StateRow label="Ports" gap={2}>
                        <Box sx={{ textAlign: "right" }}>
                            {published.map((port) => (
                                <Typography key={`${port.container}/${port.protocol ?? "tcp"}`} variant="body2">
                                    {formatPort(port)}
                                </Typography>
                            ))}
                        </Box>
                    </StateRow>
                )}
                {Boolean(app.sidecars?.length) && (
                    <StateRow label="Sidecars" gap={2}>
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
                    </StateRow>
                )}
            </List>

            <Box sx={{ display: "flex", gap: 1, mt: 2, flexWrap: "wrap" }}>
                {CONTAINER_ACTIONS.map(({ action, label, icon: ActionIcon, color, tooltip, fits }) => {
                    const actionButton = (
                        <LoadingButton
                            key={action}
                            variant="outlined"
                            size="small"
                            color={color}
                            startIcon={<ActionIcon />}
                            loading={pendingAction === action}
                            disabled={busy || (fits ? !fits(running) : false)}
                            onClick={() => runAction(action)}
                        >
                            {t(label)}
                        </LoadingButton>
                    );
                    return tooltip
                        ? <Tooltip key={action} title={<T>{tooltip}</T>}><span>{actionButton}</span></Tooltip>
                        : actionButton;
                })}
                {/* Only for an app that asks for a port at all. */}
                {Boolean(ports?.ingress?.length) && (
                    <Tooltip title={<T>Map the ports this app asks for onto host ports. A changed mapping is bound when the container is next created.</T>}>
                        <span>
                            <Button
                                variant="outlined"
                                size="small"
                                startIcon={<SettingsEthernetIcon />}
                                disabled={busy}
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
                                disabled={busy}
                                onClick={() => setSidecarsOpen(true)}
                            >
                                {t("Choose sidecars")}
                            </Button>
                        </span>
                    </Tooltip>
                )}
            </Box>

            <AppManagePorts app={app} open={portsOpen} onClose={closePorts} onRedeploy={redeploy} />

            <AppManageSidecars
                app={app}
                open={sidecarsOpen}
                onClose={closeSidecars}
                onChanged={onChanged}
                onRedeploy={redeploy}
            />

            <Divider sx={{ my: 2 }} />
        </>
    );
}
