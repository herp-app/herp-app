import type { IDateRangeValue } from "./fields/IFieldDateRange.js";
import type { IMeasureValue } from "./fields/IFieldMeasure.js";

/**
 * @file The one table of composite field types: fields whose value is a fixed object of parts
 * (measure, dateRange). api and web read it instead of naming the types by hand. It says which
 * parts a filter form offers, which part a table column sorts by and which composite the bulk
 * form treats as one closed value.
 *
 * Pure data with no runtime dependencies. Extend it here, never repeat it in api or web code.
 * Every type here also needs an empty `[]` entry in filterOperators.ts and bulkOperations.ts,
 * the test checks that. An entry with parts checks them against the keys of its value type,
 * so a renamed value key fails to compile.
 */

/** `TPart` is the key set of the value type, so the part names are checked at compile time. */
export interface CompositeFieldTypeDescriptor<TPart extends string = string> {
    /**
     * The parts a filter form offers, in this order. Missing means every part is offered.
     * The parent itself is never offered.
     */
    filterFormParts?: readonly TPart[];
    /** The part a table column sorts by. Missing means the column sorts by the field itself. */
    sortPart?: TPart;
    /**
     * True when the bulk form treats the value as one closed whole: it offers neither the field
     * nor any of its parts. Missing means the parts are offered.
     */
    bulkClosed?: boolean;
}

/** Descriptor per composite field type. */
export const COMPOSITE_FIELD_TYPES: Readonly<Record<string, CompositeFieldTypeDescriptor>> = {
    // The base amount is one unit for every value, so values in mixed units sort right.
    "measure": {
        sortPart: "baseAmount",
    } satisfies CompositeFieldTypeDescriptor<keyof IMeasureValue>,
    // The local times, the zone and seriesEnd stay out of the filter form. Request filters can still use them.
    // The bulk form offers no part: the local times, the zone and allDay only make sense together,
    // and the moments are derived from them.
    "dateRange": {
        filterFormParts: ["start", "end", "allDay"],
        sortPart: "start",
        bulkClosed: true,
    } satisfies CompositeFieldTypeDescriptor<keyof IDateRangeValue>,
};

/** True when a field of this type is a composite: a fixed object of parts. */
export function isCompositeFieldType(fieldType: string | undefined): boolean {
    return fieldType !== undefined && Object.prototype.hasOwnProperty.call(COMPOSITE_FIELD_TYPES, fieldType);
}

/** The parts a filter form offers for a composite. undefined means every part. */
export function compositeFilterFormParts(fieldType: string): readonly string[] | undefined {
    return isCompositeFieldType(fieldType) ? COMPOSITE_FIELD_TYPES[fieldType].filterFormParts : undefined;
}

/**
 * True when the filter form offers the part `partName` of a field of type `parentFieldType`.
 * A part of a field that is no composite is always offered.
 */
export function isCompositeFilterFormPart(parentFieldType: string, partName: string): boolean {
    const parts = compositeFilterFormParts(parentFieldType);
    return parts === undefined || parts.includes(partName);
}

/** True when the bulk form treats a field of this type as one closed value (see `bulkClosed`). */
export function isBulkClosedComposite(fieldType: string | undefined): boolean {
    return fieldType !== undefined && isCompositeFieldType(fieldType)
        && COMPOSITE_FIELD_TYPES[fieldType].bulkClosed === true;
}

/**
 * The path a table column sorts by: `<path>.<sortPart>` for a composite with a sort part,
 * else the path itself. `path` uses dots, like a sort object.
 */
export function sortPathForField(path: string, fieldType: string | undefined): string {
    const sortPart = fieldType !== undefined && isCompositeFieldType(fieldType)
        ? COMPOSITE_FIELD_TYPES[fieldType].sortPart
        : undefined;
    return sortPart === undefined ? path : `${path}.${sortPart}`;
}
