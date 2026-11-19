import type { IApp } from "herp-types";
import { Alert } from "herp-ui";
import { useCallback, useMemo } from "react";
import Axios from "axios";
import { Stack, Typography } from "@mui/material";
import Config from "../../../../../Config";
import { Modal } from "../../../../../app/modal/Modal";
import { useT } from "../../../../../components/translation/Translation";
import { getHid } from "../../../../../utils/helper";
import AppSidecarChoiceForm from "../../shared/AppSidecarChoiceForm";
import { optionalSidecars } from "../../shared/appSidecars";
import SaveOrRedeployButtons from "./SaveOrRedeployButtons";
import useSaveOrRedeploy from "./useSaveOrRedeploy";

/**
 * @file The dialog on the app page that changes which optional sidecars run, after the install. It
 * shows the same form as the install wizard step, built from the sidecars the operator agreed to
 * (the record), and starts at the stored choice. The choice is written with
 * `PUT /apps/:id/sidecars` and takes effect at the next redeploy, so there is a save and a save that
 * also redeploys (useSaveOrRedeploy). Closing forgets the message and the error, so the dialog
 * opens again clean.
 */

export default function AppManageSidecars({
    app, open, onClose, onChanged, onRedeploy,
}: {
    app: IApp;
    open: boolean;
    onClose: () => void;
    /** Loads the app record again, so the page shows the new choice. */
    onChanged: () => void;
    /** Recreates the container, the redeploy of the lifecycle card. */
    onRedeploy: () => Promise<void>;
}) {
    const t = useT();
    const appId = getHid(app._hid);
    const sidecars = useMemo(() => optionalSidecars(app.sidecars), [app.sidecars]);

    const write = useCallback(async (choice: Record<string, boolean>) => {
        await Axios.put(`${Config.backend_uri}/apps/${appId}/sidecars`, { sidecars: choice });
        onChanged();
    }, [appId, onChanged]);

    // The component stays mounted while the dialog is closed. `close` resets its state.
    const { error, saved, busy, actionRef, submit, save, close } = useSaveOrRedeploy<Record<string, boolean>>({
        write,
        onRedeploy,
        onClose,
        errorFallback: t("Could not save the choice of sidecars"),
    });

    if (!open || !sidecars.length) {
        return null;
    }

    return (
        <Modal
            open={open}
            label={t("Choose sidecars")}
            size="sm"
            showApply={false}
            canClose={() => busy === undefined}
            onClose={close}
        >
            <Stack spacing={2} sx={{ p: 2 }}>
                <Typography variant="body2" color="text.secondary">
                    {t("Choose which optional helper containers run next to this app. A required one always runs.")}
                </Typography>

                {error && <Alert severity="error">{error}</Alert>}
                {saved && <Alert severity="info">{t("Saved. The choice takes effect at the next redeploy.")}</Alert>}

                <AppSidecarChoiceForm
                    sidecars={sidecars}
                    choice={app.sidecarsEnabled}
                    actionRef={actionRef}
                    onChoice={submit}
                />

                <Stack direction="row" spacing={1} justifyContent="flex-end">
                    <SaveOrRedeployButtons busy={busy} onSave={save} />
                </Stack>
            </Stack>
        </Modal>
    );
}
