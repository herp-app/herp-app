import type { ISchema, IValues } from "herp-types";
import { Dialog, DialogActions, DialogContent, DialogTitle } from "herp-ui";
import type { FormActionRef } from "../../../../../components/forms/FormAction";
import type { ResourceType } from "../save/references";
import { useMemo, useRef, useState } from "react";
import { Button } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import Form from "../../../../../components/forms/Form";
import { useT, t as translateText } from "../../../../../components/translation/Translation";
import { useSystemLogMessage } from "../../../../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../../../../components/systemLogMessages/utils";
import generateTemporaryHid from "../../../../../utils/generateTemporaryHid";
import { getHid } from "../../../../../utils/helper";
import { FieldResolverProvider } from "./FieldResolver";
import { DesignerSave, useDesignerSave } from "../save/DesignerSave";
import { useFieldMigrationDecisions } from "../save/fieldMigration/useFieldMigrationDecisions";
import { addFieldChoiceItems, createAddFieldDraft, nameAddFieldDraft } from "./addFieldChoices";

/**
 * @file Dialog that adds a new field to an entity or asset type: pick the kind (see
 * addFieldChoices.ts — incl. links to records of any entity, single or as a list), label and data
 * key; the field and its link into the parent are saved in one DesignerSave.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Field kinds offered when adding a metadata / entity field. */
const FIELD_TYPE_ITEMS: Record<string, string> = addFieldChoiceItems();

export interface AddFieldDialogProps {
    /** The config the field is added to — an entity or an assetType. */
    parentType: Extract<ResourceType, "entity" | "assetType">;
    parentHid: string;
    /** The parent's current values (carries `bundle` + the `fields` map). */
    parentValues: IValues;
    open: boolean;
    onClose: () => void;
    /** Called after a successful add (owner refetches its config). */
    onAdded?: () => void;
}

/**
 * Adds a new field to a config's `fields` map (entity or assetType). Creates the
 * Field config and links it into the parent in one DesignerSave: the field
 * POSTs first, then its tempHid is rewritten to the real hid inside the parent's
 * `fields[]` on the parent PUT (see references.ts). The new field starts with a
 * type-default shape; refine widgets/options afterwards via the FieldEditHost.
 */
export default function AddFieldDialog({ parentType, parentHid, parentValues, open, onClose, onAdded }: AddFieldDialogProps) {
    if (!open) return null;
    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth closeText={translateText("Close")}>
            <FieldResolverProvider>
                <DesignerSave>
                    <AddFieldDialogInner
                        parentType={parentType}
                        parentHid={parentHid}
                        parentValues={parentValues}
                        onClose={onClose}
                        onAdded={onAdded}
                    />
                </DesignerSave>
            </FieldResolverProvider>
        </Dialog>
    );
}

function AddFieldDialogInner({ parentType, parentHid, parentValues, onClose, onAdded }: Omit<AddFieldDialogProps, "open">) {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const api = useDesignerSave();
    const actionRef = useRef<FormActionRef>(null);
    const [saving, setSaving] = useState(false);
    // A new field is required unless it says otherwise, which leaves every existing record without a
    // value it is supposed to have — so a creation can raise the backfill question too, and needs the
    // review wired. Without it the save would throw instead of asking.
    const { request: onMigrationReview, reviewNode } = useFieldMigrationDecisions();

    const schema = useMemo<ISchema>(() => ({
        fieldType: {
            _hid: generateTemporaryHid("Field__enumeration"),
            type: "field", fieldType: "enumeration", bundle: BUNDLE,
            name: "fieldType", label: "Type", items: FIELD_TYPE_ITEMS, defaultValue: "string",
        } as unknown as ISchema[string],
        label: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field", fieldType: "string", bundle: BUNDLE, name: "label", label: "Label",
        } as unknown as ISchema[string],
        name: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field", fieldType: "string", bundle: BUNDLE, name: "name", label: "Data key", optional: true,
            description: "Machine key in the stored data (defaults from the type; immutable after creation).",
        } as unknown as ISchema[string],
    }), []);

    const create = async (values: IValues) => {
        const choiceKey = String(values.fieldType ?? "string");
        const bundle = getHid(parentValues.bundle) || BUNDLE;
        const existing = (parentValues.fields ?? {}) as Record<string, unknown>;
        const taken = new Set(Object.keys(existing));

        const draft = createAddFieldDraft(choiceKey, bundle, taken);
        if (!draft) {
            addMessage(clientMessage({ title: t("Field"), message: `${t("Cannot create a field of type")} "${choiceKey}"`, variant: "error" }));
            return;
        }

        // Apply the user's label / data key (kept unique against the parent).
        let key = String(values.name ?? "").trim() || draft.key;
        while (taken.has(key)) key = `${key}_`;
        const made = nameAddFieldDraft(draft, key, String(values.label ?? "").trim() || undefined);

        // Companion creates first (e.g. a FieldMultiple's items), then the field
        // itself, then link it into the parent's fields map by tempHid.
        for (const extra of made.extraChanges) api.pushChange(extra);
        api.pushChange({ type: "field", op: { kind: "create", tempHid: made.tempHid, data: made.data as unknown as IValues } });
        const parentData: IValues = { ...parentValues, fields: { ...existing, [key]: made.tempHid } };
        api.pushChange({ type: parentType, op: { kind: "update", hid: parentHid, data: parentData } });

        setSaving(true);
        try {
            // Only an entity holds records worth filling; an asset type's fields have none.
            const entity = parentType === "entity" ? parentValues : undefined;
            await api.save({
                onMigrationReview,
                entityName: entity?.name ? String(entity.name) : undefined,
                entityBundle: entity?.bundle ? getHid(entity.bundle) : undefined,
            });
            addMessage(clientMessage({ title: t("Field"), message: `${t("Added field")} "${made.data.label}"`, variant: "success" }));
            onAdded?.();
            onClose();
        } catch (error) {
            addMessage(clientMessage({ title: t("Field"), message: (error as Error)?.message ?? t("Add failed"), variant: "error" }));
        } finally {
            setSaving(false);
        }
    };

    return <>
        {reviewNode}
        <DialogTitle>{t("Add field")}</DialogTitle>
        <DialogContent dividers>
            <Form
                hid={"addFieldForm"}
                name="addFieldForm"
                schema={schema}
                actionRef={actionRef}
                publishContext={false}
                onSubmit={create}
            />
        </DialogContent>
        <DialogActions>
            <Button onClick={onClose}>{t("Cancel")}</Button>
            <LoadingButton
                variant="contained"
                loading={saving}
                onClick={() => actionRef.current?.saved(() => undefined)}
            >
                {t("Add")}
            </LoadingButton>
        </DialogActions>
    </>;
}
