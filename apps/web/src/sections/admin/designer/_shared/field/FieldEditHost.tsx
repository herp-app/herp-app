import type { IField } from "herp-types";
import { Dialog, DialogActions, DialogContent, DialogTitle } from "herp-ui";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import useConfiguration from "../../../../../utils/useConfiguration";
import { useT, t as translateText } from "../../../../../components/translation/Translation";
import { useSystemLogMessage } from "../../../../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../../../../components/systemLogMessages/utils";
import LoadingConfiguration from "../../../../../ui/loadingIndicators/LoadingConfiguration";
import { FieldResolverProvider, useFieldResolver } from "./FieldResolver";
import { DesignerSave, useDesignerSave, useChanges } from "../save/DesignerSave";
import { useFieldMigrationDecisions } from "../save/fieldMigration/useFieldMigrationDecisions";
import { DesignerModeBoundary } from "../state/designerMode.atom";
import { normalizeForResolver } from "./normalizeForResolver";
import FieldEdit from "./FieldEdit";

export interface FieldEditHostProps {
    /** Hid of the (persisted) field to edit. */
    fieldHid: string;
    open: boolean;
    onClose: () => void;
    /** Called after a successful save (owner can refetch its config). */
    onSaved?: () => void;
    /** The entity this field belongs to — lets a field data-migration name its target collection. */
    entityName?: string;
    /** That entity's bundle (hid), so the save can ask whether it already holds records. */
    entityBundle?: string;
}

/**
 * Standalone host for `<FieldEdit>` outside a designer: a modal that seeds the
 * DesignerStore with the loaded field, wraps a real `<DesignerSave>` (persists
 * to `/fields` + `/fieldWidgets`), and offers a Save button. Reused wherever a
 * single field config is edited (Entity "Manage" field list, AssetType
 * metadata). The data key (`name`) is immutable for persisted fields — FieldEdit
 * omits it automatically (renaming is a data migration, out of scope here).
 *
 * Provider order matters: DesignerStore must wrap DesignerSave so the latter
 * forwards field/widget writes into the store (its diff is the save-plan).
 */
export default function FieldEditHost({ fieldHid, open, onClose, onSaved, entityName, entityBundle }: FieldEditHostProps) {
    if (!open) return null;
    return (
        <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth closeText={translateText("Close")}>
            <FieldResolverProvider>
                <DesignerSave>
                    <DesignerModeBoundary mode="all">
                        <FieldEditHostInner fieldHid={fieldHid} onClose={onClose} onSaved={onSaved} entityName={entityName} entityBundle={entityBundle} />
                    </DesignerModeBoundary>
                </DesignerSave>
            </FieldResolverProvider>
        </Dialog>
    );
}

function FieldEditHostInner({ fieldHid, onClose, onSaved, entityName, entityBundle }: { fieldHid: string; onClose: () => void; onSaved?: () => void; entityName?: string; entityBundle?: string }) {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const resolver = useFieldResolver();
    const api = useDesignerSave();
    const changes = useChanges();
    const { request, reviewNode } = useFieldMigrationDecisions();
    const [saving, setSaving] = useState(false);

    const { data: field } = useConfiguration<IField>(fieldHid ? `/fields/${fieldHid}` : undefined);

    const normalized = useMemo(() => (field ? normalizeForResolver(field) : undefined), [field]);
    useEffect(() => {
        if (!normalized || !resolver) return;
        // Install the loaded field (+ its embedded sub-fields/widgets) as the
        // baseline so later edits diff as UPDATEs, not creates (a missing
        // baseline would POST a duplicate field on save).
        resolver.setBaseline([normalized.value as IField, ...normalized.fields], normalized.widgets);
    }, [normalized, resolver]);

    const save = async () => {
        setSaving(true);
        try {
            await api.save({ onMigrationReview: request, entityName, entityBundle });
            addMessage(clientMessage({ title: t("Field"), message: t("Saved field"), variant: "success" }));
            onSaved?.();
            onClose();
        } catch (error) {
            addMessage(clientMessage({ title: t("Field"), message: (error as Error)?.message ?? t("Save failed"), variant: "error" }));
        } finally {
            setSaving(false);
        }
    };

    return <>
        {reviewNode}
        <DialogTitle>{field?.label ? `${t("Edit field")} · ${field.label}` : t("Edit field")}</DialogTitle>
        <DialogContent dividers>
            {!field ? <LoadingConfiguration /> : <FieldEdit hid={fieldHid} field={field} />}
        </DialogContent>
        <DialogActions>
            <Button onClick={onClose}>{t("Cancel")}</Button>
            <LoadingButton variant="contained" loading={saving} disabled={changes.length === 0} onClick={() => { void save(); }}>
                {t("Save")}
            </LoadingButton>
        </DialogActions>
    </>;
}
