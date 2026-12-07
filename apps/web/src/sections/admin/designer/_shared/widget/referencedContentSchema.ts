import type { IField, ISchema } from 'herp-types';

/**
 * @file The types whose records a reference field points at, and the merged fields of them. The
 * widget settings offer these fields as `referencedContent` pills, e.g. for the label override of a
 * reference widget. A referenceMultiple may point at records of several types.
 */

/** The part of a reference field definition this module reads. */
interface IReferencingField {
    fieldType?: string;
    reference?: { type?: string };
    references?: Array<{ type?: string }>;
}

/**
 * The types a field points at: the one type of a reference or backwards reference, every type of
 * a referenceMultiple (each once). Empty for a referenceMultiple of any type and for other fields.
 */
export function referencedTypesOf(field: IField): string[] {
    const referencing = field as unknown as IReferencingField;
    if (referencing.fieldType === 'reference' || referencing.fieldType === 'referenceBackwards') {
        return referencing.reference?.type ? [referencing.reference.type] : [];
    }
    if (referencing.fieldType === 'referenceMultiple') {
        const types = (referencing.references ?? [])
            .map((reference) => reference.type)
            .filter((type): type is string => !!type);
        return [...new Set(types)];
    }
    return [];
}

/**
 * The fields of several types in one schema. When two types have a field of the same name, the
 * first type wins. Undefined when no type has a field.
 */
export function mergeReferencedSchemas(schemas: ReadonlyArray<ISchema | undefined>): ISchema | undefined {
    const merged: ISchema = {};
    for (const schema of schemas) {
        for (const [name, field] of Object.entries(schema ?? {})) {
            if (!(name in merged)) merged[name] = field;
        }
    }
    return Object.keys(merged).length > 0 ? merged : undefined;
}
