import type { IMicroservice } from "herp-types";
import { useEffect, useState } from "react";
import Axios from "axios";
import {
    Alert, Box, Button, Card, CardContent, CardHeader,
    Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Typography,
} from "@mui/material";
import { LoadingButton } from "@mui/lab";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import Config from "../../../Config";
import T, { useT } from "../../../components/translation/Translation";
import ServiceInstallProgress from "./ServiceInstallProgress";

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

/**
 * The way out. An installed service is uninstalled — container, credentials, user, role and api
 * keys go; the delivered configuration, the migrations and all data stay, and so does the record,
 * ready for a reinstall. A not-installed record can then be removed from the list entirely.
 * Small confirms stay plain MUI dialogs on purpose — they are what a modal's guard opens.
 */
export default function ServiceManageUninstall({ service, onChanged }: { service: IMicroservice; onChanged: () => void }) {
    const t = useT();
    const [confirming, setConfirming] = useState<"uninstall" | "remove">();
    const [running, setRunning] = useState(false);
    const [runSince, setRunSince] = useState<number>();
    const [removed, setRemoved] = useState(false);
    const [error, setError] = useState<string>();

    const serviceId = service._hid.toString();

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

    const uninstall = async () => {
        setConfirming(undefined);
        setRunning(true);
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
            setRunning(false);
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

    return (
        <Card>
            <CardHeader
                title={<T>Uninstall</T>}
                titleTypographyProps={{ variant: "h4", component: "h2" }}
            />
            <CardContent>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {removed && <Alert severity="success" sx={{ mb: 2 }}>{t("The service was removed from the list.")}</Alert>}

                {service.installed ? (
                    <>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            {t("Removes the container, the handed-over credentials, the service user with its role and every api key. The delivered configuration, its migrations and all data stay — and so does this record, ready for a reinstall. Workflows using this service's nodes will fail until then.")}
                        </Typography>
                        <LoadingButton
                            variant="outlined"
                            color="error"
                            size="small"
                            startIcon={<DeleteOutlineIcon />}
                            loading={running}
                            onClick={() => setConfirming("uninstall")}
                        >
                            {t("Uninstall service")}
                        </LoadingButton>
                        {(running || runSince !== undefined) && (
                            <Box sx={{ mt: 2 }}>
                                <ServiceInstallProgress serviceId={serviceId} since={runSince} placeholder={t("Uninstalling…")} />
                            </Box>
                        )}
                    </>
                ) : (
                    <>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            {t("This service is not installed. Removing takes its record out of the list; adding it again later starts from scratch.")}
                        </Typography>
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
                    </>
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
