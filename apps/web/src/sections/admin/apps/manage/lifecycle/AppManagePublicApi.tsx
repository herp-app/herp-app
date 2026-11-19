import type { IApp, ISchema, IValues } from "herp-types";
import { Alert } from "herp-ui";
import type { FormActionRef } from "../../../../../components/forms/FormAction";
import { useMemo, useRef, useState } from "react";
import Axios from "axios";
import { Box, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import Config from "../../../../../Config";
import Form from "../../../../../components/forms/Form";
import { Modal } from "../../../../../app/modal/Modal";
import { useT } from "../../../../../components/translation/Translation";
import generateTemporaryHid from "../../../../../utils/generateTemporaryHid";
import { getHid } from "../../../../../utils/helper";
import { messageOf } from "../../shared/appErrors";
import { APP_FORM_BUNDLE } from "../../shared/appFormBundle";
import outer from "../../../../../ui/spacing/outerSpacing.module.css";

/**
 * @file The operator's word on an app's public api after its install review granted it: the prefix
 * under which herp Cloud reaches the app's api (`https://<slug>.cloud.herp.app/<prefix>/…`) can move
 * to another one, or the public api can be taken away. Granting it anew is the next install or
 * update review's, so the dialog only exists for an app that holds a prefix.
 */

const PUBLIC_API_FORM_HID = generateTemporaryHid("Form");

const SCHEMA = {
    prefix: {
        _hid: generateTemporaryHid("Field__string"),
        type: "field",
        fieldType: "string",
        bundle: APP_FORM_BUNDLE,
        name: "prefix",
        label: "Prefix",
        description: "1 to 32 lowercase letters, digits and inner hyphens; not api, apps or another name herp keeps for itself, and not one another app uses",
        optional: false,
        options: {},
    },
} as unknown as ISchema;

export default function AppManagePublicApi({
    app, open, onClose, onChanged,
}: {
    app: IApp;
    open: boolean;
    onClose: () => void;
    /** Reloads the app record, so the card shows the new prefix. */
    onChanged: () => void;
}) {
    const t = useT();
    const appId = getHid(app._hid);
    const [error, setError] = useState<string>();
    const [busy, setBusy] = useState<"save" | "remove">();
    const actionRef = useRef<FormActionRef>(null);

    const values = useMemo(() => ({ _hid: "", prefix: app.publicApiPrefix ?? "" } as unknown as IValues), [app.publicApiPrefix]);

    if (!open) {
        return null;
    }

    const put = async (prefix: string | null) => {
        setError(undefined);
        try {
            await Axios.put(`${Config.backend_uri}/apps/${appId}/public-api`, { prefix });
            onChanged();
            onClose();
        } catch (e) {
            setError(messageOf(e, "Could not change the public api"));
        } finally {
            setBusy(undefined);
        }
    };

    const submit = async (submitted: IValues) => {
        await put(String((submitted as Record<string, unknown>).prefix ?? "").trim());
    };

    const save = () => {
        setBusy("save");
        actionRef.current?.saved(() => setBusy(undefined));
    };

    const remove = async () => {
        setBusy("remove");
        await put(null);
    };

    return (
        <Modal
            open={open}
            label={t("Public API")}
            size="sm"
            showApply={false}
            canClose={() => busy === undefined}
            onClose={onClose}
        >
            <Box sx={{ p: 2 }}>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {t("herp Cloud reaches this app's api under its prefix: https://<slug>.cloud.herp.app/<prefix>/… Callers need an api key with cloud access.")}
                </Typography>

                {error && <Alert severity="error" className={outer.mb2}>{error}</Alert>}

                <Form
                    hid={PUBLIC_API_FORM_HID}
                    name="appPublicApi"
                    schema={SCHEMA}
                    publishContext={false}
                    values={values}
                    actionRef={actionRef}
                    showSaveButton={false}
                    onSubmit={submit}
                />

                <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1, mt: 2 }}>
                    <LoadingButton
                        variant="outlined"
                        color="error"
                        loading={busy === "remove"}
                        disabled={busy !== undefined}
                        onClick={remove}
                    >
                        {t("Take away")}
                    </LoadingButton>
                    <LoadingButton
                        variant="contained"
                        loading={busy === "save"}
                        disabled={busy !== undefined}
                        onClick={save}
                    >
                        {t("Save")}
                    </LoadingButton>
                </Box>
            </Box>
        </Modal>
    );
}
