import type { IServiceInstallRun, IServiceInstallStep } from "herp-types";
import { useEffect, useRef } from "react";
import { Box, CircularProgress, LinearProgress, List, ListItem, ListItemIcon, ListItemText, Stack, Typography } from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ErrorIcon from "@mui/icons-material/Error";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import { useSharedDocument } from "../../../utils/useSharedDocument";
import { useT } from "../../../components/translation/Translation";

function StepIcon({ status }: { status: IServiceInstallStep["status"] }) {
    if (status === "running") return <CircularProgress size={18} />;
    if (status === "done") return <CheckCircleIcon fontSize="small" color="success" />;
    if (status === "failed") return <ErrorIcon fontSize="small" color="error" />;
    return <RadioButtonUncheckedIcon fontSize="small" color="disabled" />;
}

/** Seconds a step took, once it has both ends. */
function duration(step: IServiceInstallStep): string | undefined {
    if (!step.startedAt || !step.endedAt) return undefined;
    return `${((step.endedAt - step.startedAt) / 1000).toFixed(1)}s`;
}

/**
 * Live view of a running installation, fed by the `serviceInstall/<hid>` shared document.
 *
 * Read-only: the server is the only writer. Joining is worthwhile even after the fact — the run is
 * kept per service, so opening this after a failed installation still shows which operation stopped
 * it and how much had already been applied.
 */
export default function ServiceInstallProgress({ serviceId, enabled = true, since, placeholder }: { serviceId: string; enabled?: boolean; since?: number; placeholder?: string }) {
    const t = useT();
    const { document } = useSharedDocument<IServiceInstallRun>({
        namespace: `/serviceInstall/${serviceId}`,
        enabled,
    });
    const logEndRef = useRef<HTMLDivElement>(null);

    const log = document?.log;
    useEffect(() => {
        // Follow the tail: the interesting line is always the newest one, and on a failure it is the
        // last thing written before everything stops.
        logEndRef.current?.scrollIntoView({ block: "nearest" });
    }, [log?.length]);

    // The run document keeps the LAST run per service, which is what makes a post-mortem readable —
    // but inside a wizard that just started a new one, the previous run's completed steps next to a
    // fresh failure read as one confusing mixture. `since` fences it: only a run started after it.
    const stale = since !== undefined && (document?.startedAt ?? 0) < since;

    if (!document?.steps || stale) {
        return (
            <Stack alignItems="center" spacing={2} sx={{ py: 3 }}>
                <CircularProgress />
                <Typography>{placeholder ?? t("Installing…")}</Typography>
            </Stack>
        );
    }

    const { steps, operations } = document;
    const showProgress = operations && operations.total > 0;

    return (
        <Stack spacing={2}>
            {/* Steps and log side by side: the log is the detail of the step currently running, and
                reading one while the other scrolls out of view defeats the purpose. Stacked below
                each other only when there is no room. */}
            <Box sx={{ display: "flex", flexDirection: { xs: "column", md: "row" }, gap: 2, alignItems: "stretch" }}>
                <List dense disablePadding sx={{ flex: "0 0 auto", minWidth: { md: 260 } }}>
                    {steps.map((step) => (
                        <ListItem key={step.key} sx={{ px: 0, py: 0.25 }}>
                            <ListItemIcon sx={{ minWidth: 32 }}><StepIcon status={step.status} /></ListItemIcon>
                            <ListItemText
                                primary={t(step.label)}
                                secondary={step.error ?? duration(step)}
                                primaryTypographyProps={{ variant: "body2" }}
                                secondaryTypographyProps={{ variant: "caption", color: step.error ? "error" : "text.secondary" }}
                            />
                        </ListItem>
                    ))}
                </List>

                {log && log.length > 0 && (
                    <Box sx={{
                        flex: 1,
                        minWidth: 0,
                        maxHeight: 260,
                        overflowY: "auto",
                        bgcolor: "action.hover",
                        borderRadius: 1,
                        p: 1,
                    }}>
                        {log.map((entry, index) => (
                            <Typography
                                key={index}
                                variant="caption"
                                component="div"
                                color={entry.level === "error" ? "error" : "text.secondary"}
                                sx={{ fontFamily: "monospace", whiteSpace: "pre-wrap", wordBreak: "break-word" }}
                            >
                                {entry.message}
                            </Typography>
                        ))}
                        <div ref={logEndRef} />
                    </Box>
                )}
            </Box>

            {showProgress && (
                <Box>
                    <Box sx={{ display: "flex", justifyContent: "space-between", mb: 0.5 }}>
                        <Typography variant="caption" color="text.secondary">{t("Applied configuration")}</Typography>
                        <Typography variant="caption" color="text.secondary">
                            {operations.done + operations.failed} / {operations.total}
                        </Typography>
                    </Box>
                    <LinearProgress
                        variant="determinate"
                        color={operations.failed > 0 ? "error" : "primary"}
                        value={Math.min(100, ((operations.done + operations.failed) / operations.total) * 100)}
                    />
                </Box>
            )}
        </Stack>
    );
}
