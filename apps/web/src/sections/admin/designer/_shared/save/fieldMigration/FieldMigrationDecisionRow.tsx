import type { IField, ISchema, IValues, HerpId, IFilter } from "herp-types";
import { Text } from "herp-ui";
import { useCallback, useMemo, useRef } from "react";
import { Box } from "@mui/material";
import Form from "../../../../../../components/forms/Form";
import generateTemporaryHid from "../../../../../../utils/generateTemporaryHid";
import type { DraftFieldMigration } from "./types";
import { hydrateField, useStoreSnapshot } from "../../field/DesignerStore";
import u from "../../../../../../ui/layout/utils.module.css";

/**
 * @file One row of the save dialog's data-migration questions: a small Form per decision. The
 * choices follow the field, e.g. "make it optional" only for a required one.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Cast a value → the transform that converts EXISTING values to the new field type. */
const CONVERT_FOR_TYPE: Record<string, { key: string; label: string }> = {
    number: { key: "toNumber", label: "Convert to number" },
    string: { key: "toString", label: "Convert to text" },
    boolean: { key: "toBoolean", label: "Convert to yes/no" },
    date: { key: "toDate", label: "Convert to date" },
};

interface Props {
    draft: DraftFieldMigration;
    onChange: (next: DraftFieldMigration) => void;
}

/**
 * One reusable data-migration decision, rendered with the mandated `<Form>` + hard-coded schema.
 * The user's choice is merged straight back into the draft (held in the save flow until persist).
 */
export default function FieldMigrationDecisionRow({ draft, onChange }: Props) {
    const formHid = useMemo<HerpId>(() => generateTemporaryHid("Content__migrationDecision"), []);
    // Keep the latest draft for the onChange merge without re-creating the schema/handler.
    const draftRef = useRef(draft);
    draftRef.current = draft;

    // The field's own definition, not one invented from its type name. A `multiple` needs its item
    // field, an `enumeration` its option list, a `reference` its target — none of which a type name
    // carries, and without them the fill input renders an empty box or nothing at all.
    const snapshot = useStoreSnapshot();
    const realField = useMemo<IField | undefined>(() => {
        const stored = snapshot?.fields?.[draft._fieldHid];
        return stored ? hydrateField(stored, snapshot) : undefined;
    }, [snapshot, draft._fieldHid]);

    const { schema, values, header } = useMemo(() => buildForm(draft, realField), [
        draft.kind, draft.field, draft.entity, draft.fieldType, realField,
        // The strategy is the one choice the schema itself depends on: what it asks for next
        // only exists once filling was chosen. Every other choice is read via draftRef in the handler.
        draft.kind === 'setDefault' ? draft.strategy : undefined,
    ]);

    const handleChange = useCallback((next: IValues) => {
        onChange(mergeChoice(draftRef.current, next));
    }, [onChange]);

    return (
        <Box sx={{ py: 1.5, borderBottom: (theme) => `1px solid ${theme.palette.divider}` }}>
            <Text className={u.mb05} variant="subtitle2">{header}</Text>
            <Form
                appliesOnChange={false}
                name="fieldMigrationDecision"
                hid={formHid}
                schema={schema}
                values={values}
                onChange={handleChange}
                publishContext={false}
                // The row persists through onChange into the draft; the review modal's own
                // "Apply & save" is what commits. A save button here does nothing.
                showSaveButton={false}
            />
        </Box>
    );
}


function buildForm(draft: DraftFieldMigration, realField?: IField): { schema: ISchema; values: IValues; header: string } {
    const label = `${draft.entity || "?"}.${draft.field}`;
    const enumField = (name: string, fieldLabel: string, items: Record<string, string>, def: string) => ({
        _hid: generateTemporaryHid("Field__enumeration"),
        type: "field", fieldType: "enumeration", bundle: BUNDLE,
        name, label: fieldLabel, items, defaultValue: def,
    });
    /**
     * The input the operator types the fill value into.
     *
     * Built from the field's real definition where we have it, so the value is entered with the very
     * widget the record uses — a tag picker with its actual options, a reference picker against its
     * actual target. A definition synthesised from the type name alone has no `items`, no `fields`
     * and no `reference`, which leaves those widgets with nothing to render and an Add button that
     * does nothing.
     *
     * A fresh `_hid` every call: this runs twice per row (the value, and the value inside each
     * conditional branch) and the Form keys its inputs by hid. The levers that would lock the input
     * are stripped — the field may be protected or disabled in its own right, but here it is just an
     * input, and it must accept a value even where the field itself no longer would.
     */
    const typedField = (name: string, fieldLabel: string, fieldType: string) =>
        realField && realField.fieldType === fieldType
            ? {
                ...realField,
                _hid: generateTemporaryHid(`Field__${fieldType}`),
                name, label: fieldLabel, optional: true,
                protected: undefined,
                defaultValue: undefined,
                options: { ...(realField as { options?: Record<string, unknown> }).options, disabled: undefined },
            }
            : {
                _hid: generateTemporaryHid(`Field__${fieldType}`),
                type: "field", fieldType, bundle: BUNDLE, name, label: fieldLabel, optional: true,
            };
    const boolField = (name: string, fieldLabel: string) => ({
        _hid: generateTemporaryHid("Field__boolean"),
        type: "field", fieldType: "boolean", bundle: BUNDLE, name, label: fieldLabel, defaultValue: false,
    });

    switch (draft.kind) {
        case "rename":
            return {
                header: `Rename ${label}: "${draft.from}" → "${draft.to}"`,
                values: { _hid: "", strategy: draft.strategy ?? "move" },
                schema: { strategy: enumField("strategy", "Existing records", { move: "Rename the stored key (keep values)", drop: "Discard the old values" }, "move") } as unknown as ISchema,
            };
        case "changeType": {
            const cast = CONVERT_FOR_TYPE[draft.toType];
            const items: Record<string, string> = { keep: "Keep values as-is", drop: "Clear the values" };
            if (cast) items[cast.key] = cast.label;
            return {
                header: `Change type ${label}: ${draft.fromType} → ${draft.toType}`,
                values: { _hid: "", convert: draft.convert ?? "keep" },
                schema: { convert: enumField("convert", "Existing values", items, "keep") } as unknown as ISchema,
            };
        }
        case "remove":
            return {
                header: `Remove ${label}`,
                values: { _hid: "", strategy: draft.strategy ?? "drop" },
                schema: { strategy: enumField("strategy", "Existing records", { drop: "Delete the values from records", keep: "Leave the values orphaned" }, "drop") } as unknown as ISchema,
            };
        case "setDefault": {
            const valueType = draft.fieldType || "string";

            // What to fill the records with is only asked once filling was chosen. Shown
            // unconditionally it reads as a second, separate setting — for a boolean field the value
            // even renders as a checkbox next to the strategy, so which was which was a guess.
            const fillWith = draft.strategy !== "fill" ? {} : {
                value: typedField("value", "Value to fill them with", valueType),
                branches: {
                    _hid: generateTemporaryHid("Field__multiple"),
                    type: "field", fieldType: "multiple", bundle: BUNDLE,
                    name: "branches", label: "Exceptions — the first matching one wins", optional: true,
                    // A document, not a block: an exception needs a condition AND a value together,
                    // where a block is an exclusive choice between variants.
                    items: {
                        _hid: generateTemporaryHid("Field__document"),
                        type: "field", fieldType: "document", bundle: BUNDLE, name: "branch", label: "Exception",
                        fields: {
                            filter: { _hid: generateTemporaryHid("Field__filter"), type: "field", fieldType: "filter", bundle: BUNDLE, name: "filter", label: "For records matching", optional: true },
                            value: typedField("value", "use this value instead", valueType),
                        },
                    },
                },
            };

            return {
                header: `Existing records · ${label}`,
                values: {
                    _hid: "",
                    strategy: draft.strategy ?? "none",
                    value: draft.value,
                    branches: draft.branches ?? [],
                },
                schema: {
                    // A dropdown, like every other decision has — and the third option is the one
                    // that makes the conflict go away instead of resolving it: a field nobody has to
                    // fill leaves the existing records valid as they are.
                    strategy: enumField("strategy", "Records without a value", {
                        none: "Leave them as they are",
                        fill: "Fill them with a value",
                        ...(draft.optionalField ? {} : { optional: "Make the field optional instead" }),
                    }, "none"),
                    ...fillWith,
                } as unknown as ISchema,
            };
        }
    }
}


type ConvertChoice = "toString" | "toNumber" | "toBoolean" | "toDate" | "keep" | "drop";

/** Merge a Form's emitted values back onto the draft, preserving the discriminant. */
function mergeChoice(draft: DraftFieldMigration, values: IValues): DraftFieldMigration {
    switch (draft.kind) {
        case "rename":
            return { ...draft, strategy: (values.strategy as "move" | "drop" | undefined) ?? draft.strategy };
        case "changeType":
            return { ...draft, convert: (values.convert as ConvertChoice | undefined) ?? draft.convert };
        case "remove":
            return { ...draft, strategy: (values.strategy as "drop" | "keep" | undefined) ?? draft.strategy };
        case "setDefault":
            return {
                ...draft,
                strategy: (values.strategy as "fill" | "optional" | "none" | undefined) ?? "none",
                value: values.value,
                branches: Array.isArray(values.branches) ? (values.branches as Array<{ filter: IFilter; value: unknown }>) : draft.branches,
            };
    }
}
