import type { IAppHealthStatus } from "herp-types";
import { CircularProgress, IconButton } from "herp-ui";
import { Box, Tooltip, Typography } from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import useConfiguration from "../../../../utils/useConfiguration";
import { useT } from "../../../../components/translation/Translation";
import { APP_HEALTH_STALE_TIME, appHealthPollInterval, appHealthQueryKey } from "./appQueries";

/**
 * @file The health lamp of one app: a colored dot, and outside the compact mode a status line
 * with a re-check button. It asks once and never polls on its own. Only `pollUntil` makes it ask
 * again every few seconds until the app is online or the deadline is over.
 */

type Props = {
    appId: string;
    /** Compact mode drops the status text + uptime line — used in dense
     *  contexts like a table cell where only the dot + tooltip fit. */
    compact?: boolean;
    /** A time (ms since epoch) until which the health is asked again every few seconds while the
     *  app is not online. The app page sets it after the app's state changed. Without it there is
     *  no polling. */
    pollUntil?: number;
};

/**
 * On-demand liveness indicator for a registered app. Probes
 * GET /apps/:id/health on mount (and on manual refresh) and renders
 * a colored dot plus a short status line. Offline carries the backend's
 * reason in the dot's tooltip. The answer stays fresh for a short time,
 * and the global `app:state` refresh asks again when the app changed.
 */
export default function AppHealthIndicator(props: Props) {
    const { appId, compact, pollUntil } = props;
    const t = useT();
    const { data, isFetching, refetch } = useConfiguration<IAppHealthStatus>(
        appId ? appHealthQueryKey(appId)[0] : undefined,
        {
            staleTime: APP_HEALTH_STALE_TIME,
            refetchInterval: (health) => appHealthPollInterval(health, pollUntil),
        },
    );

    const online = data?.online === true;
    const color = isFetching ? "warning.main" : online ? "success.main" : "error.main";
    const statusText = isFetching
        ? t("Checking…")
        : online ? t("Online") : t("Offline");
    const tooltip = !online && data?.message
        ? data.message
        : online && data?.health
            ? `v${data.health.version} · ${Math.round(data.health.uptime)}s uptime`
            : statusText;

    const dot = (
        <Box
            sx={{
                width: 12,
                height: 12,
                borderRadius: "50%",
                bgcolor: color,
                flexShrink: 0,
            }}
        />
    );

    if (compact) {
        return <Tooltip title={tooltip}>{dot}</Tooltip>;
    }

    return (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Tooltip title={tooltip}>{dot}</Tooltip>
            <Typography variant="body2">{statusText}</Typography>
            {online && data?.health && (
                <Typography variant="caption" color="text.secondary">
                    {`v${data.health.version} · ${Math.round(data.health.uptime)}s`}
                </Typography>
            )}
            <Tooltip title={t("Re-check")}>
                <span>
                    <IconButton size="small" onClick={() => refetch()} disabled={isFetching}>
                        {isFetching ? <CircularProgress size={14} /> : <RefreshIcon sx={{ fontSize: 16 }} />}
                    </IconButton>
                </span>
            </Tooltip>
        </Box>
    );
}
