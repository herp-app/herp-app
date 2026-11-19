import type { IApp } from "herp-types";
import { Alert } from "herp-ui";
import { useState } from "react";
import Axios from "axios";
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Tooltip,
} from "@mui/material";
import { LoadingButton } from "@mui/lab";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import Config from "../../../../../Config";
import T, { useT } from "../../../../../components/translation/Translation";
import { Modal } from "../../../../../app/modal/Modal";
import { getHid } from "../../../../../utils/helper";
import AppInstallProgress from "../../wizards/AppInstallProgress";
import { messageOf } from "../../shared/appErrors";
import useUninstallRun from "./useUninstallRun";
import outer from "../../../../../ui/spacing/outerSpacing.module.css";

/**
 * @file The last button of the lifecycle card. An installed app gets "Uninstall app", with a
 * confirm dialog and a window that shows the run. An app that is not installed gets "Remove app",
 * which takes its record out of the list after a confirm.
 */

export default function LifecycleUninstall({ app, removed, onChanged, onError, onRemoved }: {
    app: IApp;
    /** Whether the record was removed. The card shows the message, the button is off. */
    removed: boolean;
    /** Loads the app record again after an uninstall. */
    onChanged: () => void;
    /** Shows the reason of a failed removal in the card, or clears it with undefined. */
    onError: (message: string | undefined) => void;
    onRemoved: () => void;
}) {
    const t = useT();
    const appId = getHid(app._hid);
    const [confirming, setConfirming] = useState<"uninstall" | "remove">();
    const uninstallRun = useUninstallRun(appId, onChanged);

    const uninstall = () => {
        setConfirming(undefined);
        void uninstallRun.start();
    };

    const remove = async () => {
        setConfirming(undefined);
        onError(undefined);
        try {
            await Axios.delete(`${Config.backend_uri}/apps/${appId}`);
            onRemoved();
        } catch (e) {
            onError(messageOf(e, "Remove failed"));
        }
    };

    return (
        <>
            {app.installed ? (
                <Tooltip title={<T>Removes the container, the handed-over credentials, the app user with its role and every api key. The delivered configuration, its migrations and all data stay — and so does this record, ready for a reinstall.</T>}>
                    <span>
                        <LoadingButton
                            variant="outlined"
                            color="error"
                            size="small"
                            startIcon={<DeleteOutlineIcon />}
                            loading={uninstallRun.running}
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

            {/* The window of the running uninstall. A click on the backdrop does not close it,
                and while the run is on its way nothing closes it. */}
            <Modal
                open={uninstallRun.open}
                label={t("Uninstall app")}
                size="md"
                onClose={uninstallRun.close}
                closeOnBackdrop={false}
                canClose={() => !uninstallRun.running}
                showApply={false}
            >
                <Box sx={{ p: 2 }}>
                    <AppInstallProgress appId={appId} since={uninstallRun.runSince} placeholder={t("Uninstalling…")} />

                    {!uninstallRun.running && uninstallRun.error && (
                        <Alert severity="error" className={outer.mt2}>{uninstallRun.error}</Alert>
                    )}
                    {!uninstallRun.running && uninstallRun.done && (
                        <Alert severity="success" className={outer.mt2}>
                            {t("The app was uninstalled. Its record stays in the list, ready for a reinstall.")}
                        </Alert>
                    )}
                    {!uninstallRun.running && (
                        <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 2 }}>
                            <Button variant="contained" onClick={uninstallRun.close}>{t("Close")}</Button>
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
        </>
    );
}
