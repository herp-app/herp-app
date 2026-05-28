import type { IMicroserviceHealthStatus } from "herp-types";
import { Box, CircularProgress, IconButton, Tooltip, Typography } from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import useConfiguration from "../../../utils/useConfiguration";
import T, { useT } from "../../../components/translation/Translation";

type Props = {
    serviceId: string;
    /** Compact mode drops the status text + uptime line — used in dense
     *  contexts like a table cell where only the dot + tooltip fit. */
    compact?: boolean;
};

/**
 * On-demand liveness indicator for a registered microservice. Probes
 * GET /services/:id/health on mount (and on manual refresh) and renders
 * a colored dot plus a short status line. Offline carries the backend's
 * reason in the dot's tooltip.
 */
export default function ServiceHealthIndicator(props: Props) {
    const { serviceId, compact } = props;
    const t = useT();
    const { data, isFetching, refetch } = useConfiguration<IMicroserviceHealthStatus>(
        serviceId ? `/services/${serviceId}/health` : undefined,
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
            <Typography variant="body2"><T>{statusText}</T></Typography>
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
