/**
 * fieldType-specific extras for `type=field` configs.
 *
 * The dump script (`apps/api/src/scripts/dumpSchemas.ts`) emits a flat list of
 * fields shared by every fieldType. The keys below are conditional on the
 * concrete `fieldType:` value and are merged in by `fieldsAt()` only when that
 * value is known.
 */
import type { FieldDef } from "./registry";

const FIELD_TYPE_EXTRAS: Record<string, FieldDef[]> = {
    block: [
        { key: "fields", optional: false, label: "Sub-field definitions keyed by name" },
    ],
    document: [
        { key: "fields", optional: false, label: "Sub-field definitions keyed by name" },
    ],
    multiple: [
        { key: "items", optional: false, label: "Single-item field definition or _hid", references: ["Field"] },
    ],
    enumeration: [
        { key: "items", optional: false, label: "Map of value → label" },
    ],
    keyValue: [
        { key: "items", optional: false, label: "Single-item field definition" },
    ],
    reference: [
        { key: "reference", optional: false, label: "{ type: <TargetType> }" },
    ],
    referenceMultiple: [
        { key: "references", optional: false, label: "[{ type: <TargetType> }, ...]" },
    ],
    referenceBackwards: [
        { key: "reference", optional: false, label: "{ type: <TargetType> }" },
    ],
};

export function fieldTypeExtras(fieldType: string | undefined): FieldDef[] {
    if (!fieldType) return [];
    return FIELD_TYPE_EXTRAS[fieldType] ?? [];
}
