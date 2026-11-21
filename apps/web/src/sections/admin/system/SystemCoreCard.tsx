import { Avatar, Box, Card, Chip, Divider, Tooltip, Typography } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import type { ICoreUpdateStatus } from "herp-types";
import logo from "../../../assets/logo.svg";
import { useT } from "../../../components/translation/Translation";
import { queryClient } from "../../../Initializer";
import CoreUpdateWizard from "../apps/wizards/CoreUpdateWizard";

/**
 * The core widget of the System dashboard — herp itself.
 *
 * Mounted as a code slot-override into the system dashboard's `core` slot (see
 * `dashboardSlotOverrides`), fed by `/system/update`: what the instance is (version) and whether
 * something newer waits on the followed image. A core that does not manage its own container
 * (dev, `provider: none`) still shows its version and says its updates happen outside herp.
 *
 * Renders a quiet note when the endpoint gives no answer — an older api or a user without the
 * `System:read` permission gets an honest empty state, not a broken widget.
 */
const SystemCoreCard = () => {
    const t = useT();

    // Same cadence as the apps' badge feed: the answer is server-cached, discovery itself is
    // the hourly sweep (or an explicit check from the update dialog).
    const { data: status, isError } = useQuery<ICoreUpdateStatus>(
        [`/system/update`],
        { refetchInterval: 120_000, refetchOnWindowFocus: false, retry: false },
    );

    if (!status || isError) {
        return (
            <Typography variant="body2" color="text.secondary">
                {t("The system state is not readable — the api is older than this interface or the permission is missing.")}
            </Typography>
        );
    }

    return (
        <Card variant="outlined" sx={{ p: 2 }}>
            {/* Identity row: logo and name — everything else sits below it, full width. */}
            <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 2 }}>
                <Avatar src={logo} alt="herp" variant="rounded" sx={{ width: 40, height: 40 }} />
                <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                        <Typography variant="h6">herp</Typography>
                        {status.pending && (
                            <Tooltip title={t("A newer version is available")}>
                                <Chip size="small" color="warning" label={status.pending.version} />
                            </Tooltip>
                        )}
                    </Box>
                    <Typography variant="body2" color="text.secondary">
                        {t("The herp core system")}
                    </Typography>
                </Box>
            </Box>
            <Divider sx={{ mb: 2 }} />

            {/* The facts, in the same label/value rows the endpoints card uses. */}
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1 }}>
                <Typography variant="body2" color="text.secondary">{t("Version")}</Typography>
                <Typography variant="body2">
                    {status.version ? `v${status.version}` : t("unknown")}
                </Typography>
            </Box>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Typography variant="body2" color="text.secondary">{t("Updates")}</Typography>
                <Typography variant="body2">
                    {status.managed
                        ? t("Managed container")
                        : t("Managed outside herp")}
                </Typography>
            </Box>

            {status.managed && (
                <Box sx={{ mt: 2 }}>
                    <CoreUpdateWizard
                        status={status}
                        onUpdated={() => queryClient.invalidateQueries([`/system/update`])}
                    />
                </Box>
            )}
        </Card>
    );
};

export default SystemCoreCard;
