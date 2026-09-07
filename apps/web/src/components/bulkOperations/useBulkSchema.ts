import type { BulkOperationKey, BulkOperationValueShape, IField, ISchema } from "herp-types";
import { BULK_OPERATIONS } from "herp-types";
import { useMemo } from "react";
import { t } from "../translation/Translation";

export interface BulkFieldOption {
    /** Delimited field path as the schema names it (`address/street`). */
    path: string;
    label: string;
    fieldType: string;
    group: string;
}

export interface BulkOperationOption {
    key: BulkOperationKey;
    label: string;
    valueShape: BulkOperationValueShape;
}

export interface BulkSchemaInfo {
    fieldOptions: Array<BulkFieldOption>;
    getOperationsForField: (fieldPath: string) => Array<BulkOperationOption>;
    getValueField: (fieldPath: string, operation: string) => IField | undefined;
}

/**
 * Extracts field options, operation lookups and value field definitions from
 * a bulk-operation form schema served by `…/bulk-schema` (BulkOperationFormSchema).
 * The sibling of useFilterSchema.
 *
 * Schema structure:
 * schema.operations.items.fields = {
 *   "fieldPath": { fieldType: "block", label: "...", fields: { set: {...}, append: {...} } }
 * }
 */
export function useBulkSchema(schema: ISchema | undefined): BulkSchemaInfo {
    return useMemo(() => buildBulkSchemaInfo(schema), [schema]);
}

/** Pure worker behind {@link useBulkSchema} — extracted for spec coverage. */
export function buildBulkSchemaInfo(schema: ISchema | undefined): BulkSchemaInfo {
    const blocks = getBulkSchemaFields(schema);
    const fieldOptions: BulkFieldOption[] = [];

    if (blocks) {
        for (const [path, block] of Object.entries(blocks)) {
            if (!block || typeof block !== "object" || !("fields" in block)) continue;
            const label = resolveLabel(block.label ?? path);
            const labelParts = label.split(" - ");
            fieldOptions.push({
                path,
                label,
                fieldType: extractInnerFieldType(block),
                group: labelParts.length > 1 ? labelParts.slice(0, -1).join(" - ") : "",
            });
        }
    }

    const getOperationsForField = (fieldPath: string): BulkOperationOption[] => {
        const block = blocks?.[fieldPath];
        if (!block?.fields) return [];
        return Object.entries(block.fields as ISchema)
            .filter(([key]) => key in BULK_OPERATIONS)
            .map(([key, field]) => {
                const descriptor = BULK_OPERATIONS[key as BulkOperationKey];
                return { key: descriptor.key, label: t(field.label ?? descriptor.label), valueShape: descriptor.valueShape };
            });
    };

    const getValueField = (fieldPath: string, operation: string): IField | undefined => {
        const block = blocks?.[fieldPath];
        if (!block?.fields) return undefined;
        return (block.fields as ISchema)[operation];
    };

    return { fieldOptions, getOperationsForField, getValueField };
}

/** Resolves translation expressions like "{{t(Field Label)}}" to their translated string. */
function resolveLabel(label: string): string {
    return label.replace(/\{\{t\(([^)]+)\)\}\}/g, (_, text) => t(text));
}

/** The operation sub-fields are spread copies of the source field — read the
 *  real fieldType from `set` (every editable type offers it). */
function extractInnerFieldType(block: IField): string {
    const subFields = (block as { fields?: ISchema }).fields;
    const set = subFields?.set;
    if (set?.fieldType) return set.fieldType;
    for (const sub of Object.values(subFields ?? {})) {
        if (sub?.fieldType) return sub.fieldType;
    }
    return block.fieldType ?? "string";
}

function getBulkSchemaFields(schema: ISchema | undefined): ISchema | undefined {
    if (!schema) return undefined;
    const operations = (schema as { operations?: { items?: { fields?: ISchema } } }).operations;
    return operations?.items?.fields;
}
