import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldPercentageOptions extends IFieldOptions {
    /** Bounds in FRACTION form (0.1 = 10%), like the stored value. */
    min?: number;
    max?: number;
    /** Decimal places of the FRACTION the value is rounded to (4 = 0.1234 = 12.34%). */
    precision?: number;
}

/**
 * A percentage stored as its FRACTION (0.19 for 19%) — the form arithmetic
 * consumes directly, killing the 20-vs-0.20 factor-100 bug class. Widgets
 * convert ×100 for input and display.
 */
export interface IFieldPercentage extends IField<IFieldPercentageOptions> {
    fieldType: "percentage";
    defaultValue?: number;
}
