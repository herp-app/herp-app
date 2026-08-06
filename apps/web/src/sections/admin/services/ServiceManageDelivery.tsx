import type { IMicroservice } from "herp-types";
import { useState } from "react";
import Axios from "axios";
import { Alert, Card, CardContent, CardHeader, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import ReplayIcon from "@mui/icons-material/Replay";
import Config from "../../../Config";
import T, { useT } from "../../../components/translation/Translation";

/**
 * Drift repair for what the service delivered: re-applies the delivered configuration exactly as
 * it was approved at install time. The server refuses when the package no longer hashes to the
 * recorded consent — new content is an update's business — so this button can never apply anything
 * the operator has not seen.
 */
export default function ServiceManageDelivery({ service }: { service: IMicroservice }) {
    const t = useT();
    const [pending, setPending] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState<string>();

    const run = async () => {
        setPending(true);
        setDone(false);
        setError(undefined);
        try {
            await Axios.post(`${Config.backend_uri}/services/${service._hid.toString()}/reapply-configuration`);
            setDone(true);
        } catch (e) {
            const message = Axios.isAxiosError(e)
                ? (e.response?.data as { message?: string })?.message ?? e.message
                : e instanceof Error ? e.message : "Reapply failed";
            setError(message);
        } finally {
            setPending(false);
        }
    };

    return (
        <Card>
            <CardHeader
                title={<T>Delivered configuration</T>}
                titleTypographyProps={{ variant: "h4", component: "h2" }}
            />
            <CardContent>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {done && <Alert severity="success" sx={{ mb: 2 }}>{t("The delivered configuration was re-applied.")}</Alert>}
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {t("Puts back what this service delivered, exactly as it was approved — the way back after a local edit went sideways. A changed package is refused; new content goes through an update.")}
                </Typography>
                <LoadingButton
                    variant="outlined"
                    size="small"
                    startIcon={<ReplayIcon />}
                    loading={pending}
                    onClick={run}
                >
                    {t("Reapply configuration")}
                </LoadingButton>
            </CardContent>
        </Card>
    );
}
