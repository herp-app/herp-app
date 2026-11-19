import type { IValues } from "herp-types";
import { Dialog, DialogActions, DialogContent, DialogTitle } from "herp-ui";
import type { ResourceType } from "../save/references";
import { useState } from "react";
import { Button, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import Axios from "axios";
import Config from "../../../../../Config";
import { useT } from "../../../../../components/translation/Translation";
import { useSystemLogMessage } from "../../../../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../../../../components/systemLogMessages/utils";
import { DesignerSave, useDesignerSave } from "../save/DesignerSave";

export interface RemoveFieldDialogProps {
    /** The config the field is removed from — an entity or an assetType. */
    parentType: Extract<ResourceType, "entity" | "assetType">;
    parentHid: string;
    parentValues: IValues;
    /** The data key in the parent's `fields` map. */
    fieldKey: string;
    /** The field config hid (best-effort deleted after unlink). */
    fieldHid: string;
    fieldLabel?: string;
    open: boolean;
    onClose: () => void;
    onRemoved?: () => void;
}

/**
 * Removes a field from a config's `fields` map. Unlinks via a DesignerSave
 * parent update (so the embedded/hid `fields[]` is flattened correctly on the
 * wire), then best-effort deletes the now-orphaned field config. A field shared
 * with another config stays (its delete fails silently) — only the link is cut.
 */
export default function RemoveFieldDialog({ open, ...rest }: RemoveFieldDialogProps) {
    if (!open) return null;
    return (
        <Dialog role="alertdialog" open={open} onClose={rest.onClose} maxWidth="xs" fullWidth>
            <DesignerSave>
                <RemoveFieldDialogInner {...rest} />
            </DesignerSave>
        </Dialog>
    );
}

function RemoveFieldDialogInner({ parentType, parentHid, parentValues, fieldKey, fieldHid, fieldLabel, onClose, onRemoved }: Omit<RemoveFieldDialogProps, "open">) {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const api = useDesignerSave();
    const [busy, setBusy] = useState(false);

    const remove = async () => {
        setBusy(true);
        try {
            const nextFields = { ...((parentValues.fields ?? {}) as Record<string, unknown>) };
            delete nextFields[fieldKey];
            api.pushChange({ type: parentType, op: { kind: "update", hid: parentHid, data: { ...parentValues, fields: nextFields } } });
            await api.save();
            // Best-effort cleanup of the unlinked field config (ignore when it's
            // still referenced elsewhere — the unlink already succeeded).
            if (fieldHid) await Axios.delete(`${Config.backend_uri}/fields/${fieldHid}`).catch(() => undefined);
            addMessage(clientMessage({ title: t("Field"), message: `${t("Removed field")} "${fieldLabel ?? fieldKey}"`, variant: "success" }));
            onRemoved?.();
            onClose();
        } catch (error) {
            addMessage(clientMessage({ title: t("Field"), message: (error as Error)?.message ?? t("Remove failed"), variant: "error" }));
        } finally {
            setBusy(false);
        }
    };

    return <>
        <DialogTitle>{t("Remove field")}</DialogTitle>
        <DialogContent dividers>
            <Typography variant="body2">
                {t("Remove")} „{fieldLabel ?? fieldKey}"? {t("Existing records keep their stored value; new records lose this field.")}
            </Typography>
        </DialogContent>
        <DialogActions>
            <Button onClick={onClose}>{t("Cancel")}</Button>
            <LoadingButton color="error" variant="contained" loading={busy} onClick={() => { void remove(); }}>
                {t("Remove")}
            </LoadingButton>
        </DialogActions>
    </>;
}
