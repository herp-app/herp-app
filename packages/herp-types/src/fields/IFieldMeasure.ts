import type { IField, IFieldOptions } from "../IFields.js";
import type { MeasureDimension } from "../IList.js";

/**
 * The stored value of a `measure` field — a fixed one-level object.
 * `baseAmount` is DERIVED on validation (amount × the unit's list factor,
 * or amount when the unit has no factor) and is what filters, sorts and
 * aggregations target for cross-unit correctness. Incoming values never
 * set it; the field recomputes it on every write.
 */
export interface IMeasureValue {
    amount: number;
    unit: string;
    baseAmount?: number;
}

export interface IFieldMeasureOptions extends IFieldOptions {
    /** The dimension the unit must belong to. Constrains the unit items. */
    dimension: MeasureDimension;
    /** Optional restriction to a subset of the dimension's units (e.g. [EUR]). */
    units?: Array<string>;
    /**
     * Decimal places `amount` is rounded to on validation. Currency fields
     * default to the currency's minorUnits; other dimensions stay unrounded
     * unless set.
     */
    precision?: number;
    /**
     * Storage unit: every accepted value is CONVERTED to this unit on write
     * (5 in → 127 mm), so the DB always holds one unit — for fields where the
     * entered unit is input convenience, not information (dimensions,
     * weights). Requires factors on all offered units.
     */
    normalizeTo?: string;
}

export interface IFieldMeasure extends IField<IFieldMeasureOptions> {
    fieldType: "measure";
    defaultValue?: IMeasureValue;
}
