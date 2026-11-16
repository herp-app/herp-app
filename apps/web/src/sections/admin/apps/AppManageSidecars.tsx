import type { IApp } from "herp-types";
import type { FormActionRef } from "../../../components/forms/FormAction";
import { useCallback, useMemo, useRef, useState } from "react";
import Axios from "axios";
import { Alert, Stack, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import Config from "../../../Config";
import { Modal } from "../../../app/modal/Modal";
import { useT } from "../../../components/translation/Translation";
import { getHid } from "../../../utils/helper";
import AppSidecarChoiceForm from "./AppSidecarChoiceForm";
import { optionalSidecars } from "./appSidecars";

/**
 * @file The dialog on the app page that changes which optional sidecars run, after the install. It
 * shows the same form as the install wizard step, built from the sidecars the operator agreed to
 * (the record), and starts at the stored choice. The choice is written with
 * `PUT /apps/:id/sidecars` and takes effect at the next redeploy, so there is a save and a save that
 * also redeploys, like in the ports dialog. Closing forgets the message and the error, so the dialog
 * opens again clean.
 */

type SaveMode = "save" | "saveRedeploy";

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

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
    const [error, setError] = useState<string>();
    const [saved, setSaved] = useState(false);
    const [busy, setBusy] = useState<SaveMode>();
    const actionRef = useRef<FormActionRef>(null);
    // What the pending submit is for. A ref, not state: the form calls the submit from `saved()`
    // and would read the state as it was when the form last rendered.
    const intent = useRef<SaveMode>("save");

    const sidecars = useMemo(() => optionalSidecars(app.sidecars), [app.sidecars]);

    // The component stays mounted while the dialog is closed, so its state is reset here.
    const close = useCallback(() => {
        setError(undefined);
        setSaved(false);
        setBusy(undefined);
        onClose();
    }, [onClose]);

    const submit = useCallback(async (choice: Record<string, boolean>) => {
        setError(undefined);
        setSaved(false);
        try {
            await Axios.put(`${Config.backend_uri}/apps/${appId}/sidecars`, { sidecars: choice });
            onChanged();
            if (intent.current === "saveRedeploy") {
                await onRedeploy();
                close();
                return;
            }
            setSaved(true);
        } catch (e) {
            setError(messageOf(e, t("Could not save the choice of sidecars")));
        }
    }, [appId, onChanged, onRedeploy, close, t]);

    if (!open || !sidecars.length) {
        return null;
    }

    const save = (mode: SaveMode) => {
        intent.current = mode;
        setBusy(mode);
        actionRef.current?.saved(() => setBusy(undefined));
    };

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
                    <LoadingButton
                        variant="outlined"
                        loading={busy === "save"}
                        disabled={busy !== undefined}
                        onClick={() => save("save")}
                    >
                        {t("Save")}
                    </LoadingButton>
                    <LoadingButton
                        variant="contained"
                        loading={busy === "saveRedeploy"}
                        disabled={busy !== undefined}
                        onClick={() => save("saveRedeploy")}
                    >
                        {t("Save & redeploy")}
                    </LoadingButton>
                </Stack>
            </Stack>
        </Modal>
    );
}
