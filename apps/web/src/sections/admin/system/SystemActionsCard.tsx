import { useEffect, useState } from "react";
import { Alert, CircularProgress } from "herp-ui";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import {
    Box,
    Button,
    Card,
    CardContent,
    CardHeader,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Divider,
    Typography,
} from "@mui/material";
import { LoadingButton } from "@mui/lab";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import SyncIcon from "@mui/icons-material/Sync";
import type { ICoreVersionInfo } from "herp-types";
import Config from "../../../Config";
import { useT } from "../../../components/translation/Translation";

/** Seconds → "3d 4h 12m" (the largest three units that are non-zero, seconds only under a minute). */
const formatUptime = (seconds: number): string => {
    if (seconds < 60) {
        return `${Math.max(0, Math.round(seconds))}s`;
    }
    const days = Math.floor(seconds / 86_400);
    const hours = Math.floor((seconds % 86_400) / 3_600);
    const minutes = Math.floor((seconds % 3_600) / 60);
    return [days ? `${days}d` : "", hours ? `${hours}h` : "", `${minutes}m`].filter(Boolean).join(" ");
};

// An action row: explanation left, button right. When the card gets too narrow the button wraps
// under the text instead of squeezing its label onto two lines.
const ACTION_ROW = { display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", columnGap: 2, rowGap: 1 } as const;
const ACTION_TEXT = { color: "text.secondary", flex: "1 1 14rem" } as const;
const ACTION_BUTTON = { flexShrink: 0, whiteSpace: "nowrap" } as const;

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

/**
 * The System dashboard's endpoint card: uptime, configuration reload, restart.
 *
 * Mounted as the `actions` slot override. Each action reports inline in the card — no toasts:
 * the card is the surface the operator is looking at. The restart follows the update wizard's
 * discipline: the api answers first, goes down, and the card watches health come back before it
 * calls the restart done.
 */
const SystemActionsCard = () => {
    const t = useT();
    const [reloading, setReloading] = useState(false);
    const [reloadResult, setReloadResult] = useState<{ severity: "success" | "error"; text: string }>();
    const [confirmRestart, setConfirmRestart] = useState(false);
    const [restartPhase, setRestartPhase] = useState<"idle" | "restarting" | "done" | "failed">("idle");
    const [restartError, setRestartError] = useState<string>();

    const { data: health, refetch: refetchHealth } = useQuery<{ status: string; uptime?: number }>(
        [`/health`],
        { refetchInterval: 60_000, refetchOnWindowFocus: false, retry: false },
    );
    // Managed decides whether a restart is herp's to offer at all.
    const { data: version } = useQuery<ICoreVersionInfo>(
        [`/system/version`],
        { refetchOnWindowFocus: false, retry: false },
    );

    // The restart watcher: wait for health to fall over, then to answer again. Bounded — a core
    // that never comes back within two minutes is a failure to report, not to poll forever.
    useEffect(() => {
        if (restartPhase !== "restarting") {
            return;
        }
        let sawDown = false;
        const startedAt = Date.now();
        const timer = setInterval(async () => {
            if (Date.now() - startedAt > 120_000) {
                setRestartError(t("The api did not come back within two minutes — check the container's logs."));
                setRestartPhase("failed");
                return;
            }
            try {
                await Axios.get(`${Config.backend_uri}/health`, { timeout: 2_000 });
                if (sawDown) {
                    setRestartPhase("done");
                    void refetchHealth();
                }
            } catch {
                sawDown = true;
            }
        }, 2_000);
        return () => clearInterval(timer);
    }, [restartPhase, refetchHealth, t]);

    const reloadConfiguration = async () => {
        setReloading(true);
        setReloadResult(undefined);
        try {
            await Axios.post(`${Config.backend_uri}/configuration/reload`);
            setReloadResult({ severity: "success", text: t("Configuration reloaded from disk.") });
        } catch (e) {
            setReloadResult({ severity: "error", text: messageOf(e, "Reload failed") });
        } finally {
            setReloading(false);
        }
    };

    const restart = async () => {
        setConfirmRestart(false);
        setRestartError(undefined);
        setRestartPhase("restarting");
        try {
            await Axios.post(`${Config.backend_uri}/system/restart`);
        } catch (e) {
            setRestartError(messageOf(e, "Restart failed"));
            setRestartPhase("failed");
        }
    };

    return (
        <Card variant="outlined">
            <CardHeader title={t("System Endpoints")} />
            <CardContent>
                <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
                    <Typography variant="body2" color="text.secondary">{t("Uptime")}</Typography>
                    <Typography variant="body2">
                        {health?.uptime !== undefined ? formatUptime(health.uptime) : "—"}
                    </Typography>
                </Box>
                <Divider sx={{ mb: 2 }} />

                <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
                    <Box sx={ACTION_ROW}>
                        <Typography variant="body2" sx={ACTION_TEXT}>
                            {t("Re-read the configuration files and rebuild the registries — for yml changed outside herp.")}
                        </Typography>
                        <LoadingButton size="small" sx={ACTION_BUTTON} loading={reloading} startIcon={<SyncIcon />} onClick={reloadConfiguration}>
                            {t("Reload configuration")}
                        </LoadingButton>
                    </Box>
                    {reloadResult && <Alert severity={reloadResult.severity}>{reloadResult.text}</Alert>}

                    {version?.managed && (
                        <>
                            <Box sx={ACTION_ROW}>
                                <Typography variant="body2" sx={ACTION_TEXT}>
                                    {t("Restart the core container. herp is briefly unavailable; the page reconnects.")}
                                </Typography>
                                <Button
                                    size="small"
                                    sx={ACTION_BUTTON}
                                    color="warning"
                                    startIcon={<RestartAltIcon />}
                                    disabled={restartPhase === "restarting"}
                                    onClick={() => setConfirmRestart(true)}
                                >
                                    {t("Restart")}
                                </Button>
                            </Box>
                            {restartPhase === "restarting" && (
                                <Alert severity="info" icon={<CircularProgress size={18} />}>
                                    {t("herp is restarting — waiting for the api to answer again…")}
                                </Alert>
                            )}
                            {restartPhase === "done" && (
                                <Alert severity="success" onClose={() => setRestartPhase("idle")}>
                                    {t("herp is back.")}
                                </Alert>
                            )}
                            {restartPhase === "failed" && (
                                <Alert severity="error" onClose={() => setRestartPhase("idle")}>
                                    {restartError ?? t("Restart failed")}
                                </Alert>
                            )}
                        </>
                    )}
                </Box>
            </CardContent>

            <Dialog open={confirmRestart} onClose={() => setConfirmRestart(false)}>
                <DialogTitle>{t("Restart herp?")}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t("The core container restarts and herp is unavailable for a moment. Nothing is updated or changed — it is the same version coming back.")}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmRestart(false)}>{t("Cancel")}</Button>
                    <Button color="warning" variant="contained" onClick={restart}>{t("Restart")}</Button>
                </DialogActions>
            </Dialog>
        </Card>
    );
};

export default SystemActionsCard;
