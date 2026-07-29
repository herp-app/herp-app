import type { ISchema, IValues, HerpId, IFilter } from "herp-types";
import { useCallback, useMemo, useRef } from "react";
import { Box, Typography } from "@mui/material";
import Form from "../../../../../../components/forms/Form";
import generateTemporaryHid from "../../../../../../utils/generateTemporaryHid";
import type { DraftFieldMigration } from "./types";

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

    const { schema, values, header } = useMemo(() => buildForm(draft), [
        draft.kind, draft.field, draft.entity, draft.fieldType,
        // choice fields are read via draftRef inside the handler, not needed as deps
    ]);

    const handleChange = useCallback((next: IValues) => {
        onChange(mergeChoice(draftRef.current, next));
    }, [onChange]);

    return (
        <Box sx={{ py: 1.5, borderBottom: (theme) => `1px solid ${theme.palette.divider}` }}>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{header}</Typography>
            <Form
                name="fieldMigrationDecision"
                hid={formHid}
                schema={schema}
                values={values}
                onChange={handleChange}
                publishContext={false}
            />
        </Box>
    );
}


function buildForm(draft: DraftFieldMigration): { schema: ISchema; values: IValues; header: string } {
    const label = `${draft.entity || "?"}.${draft.field}`;
    const enumField = (name: string, fieldLabel: string, items: Record<string, string>, def: string) => ({
        _hid: generateTemporaryHid("Field__enumeration"),
        type: "field", fieldType: "enumeration", bundle: BUNDLE,
        name, label: fieldLabel, items, defaultValue: def,
    });
    const typedField = (name: string, fieldLabel: string, fieldType: string) => ({
        _hid: generateTemporaryHid(`Field__${fieldType}`),
        type: "field", fieldType, bundle: BUNDLE, name, label: fieldLabel, optional: true,
    });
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
            return {
                header: `Default value ${label}`,
                values: {
                    _hid: "",
                    backfill: draft.backfill ?? false,
                    value: draft.value,
                    branches: draft.branches ?? [],
                },
                schema: {
                    backfill: boolField("backfill", "Backfill existing records"),
                    value: typedField("value", "Fill value", valueType),
                    branches: {
                        _hid: generateTemporaryHid("Field__multiple"),
                        type: "field", fieldType: "multiple", bundle: BUNDLE,
                        name: "branches", label: "Conditional overrides (first match wins)", optional: true,
                        items: {
                            _hid: generateTemporaryHid("Field__block"),
                            type: "field", fieldType: "block", bundle: BUNDLE, name: "branch", label: "Override",
                            fields: {
                                filter: { _hid: generateTemporaryHid("Field__filter"), type: "field", fieldType: "filter", bundle: BUNDLE, name: "filter", label: "When", optional: true },
                                value: typedField("value", "Use value", valueType),
                            },
                        },
                    },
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
                backfill: Boolean(values.backfill),
                value: values.value,
                branches: Array.isArray(values.branches) ? (values.branches as Array<{ filter: IFilter; value: unknown }>) : draft.branches,
            };
    }
}
