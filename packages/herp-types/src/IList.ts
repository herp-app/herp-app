import type { Hid } from "./Hid.js";

/**
 * Dimensions the platform can convert within (see notes/FIELD_TYPES_PLAN.md,
 * "Where units live"). Conversion is only defined WITHIN one dimension via a
 * unit's `factor` to the dimension's base unit — never across dimensions.
 * Currency deliberately has no factors (rates are time-dependent).
 */
export const MEASURE_DIMENSIONS = [
    "length",
    "area",
    "volume",
    "mass",
    "duration",
    "count",
    "currency",
    "ratio",
] as const;

export type MeasureDimension = typeof MEASURE_DIMENSIONS[number];

/**
 * One item of a `list` configuration. `key` is the stored value and immutable;
 * every field beyond the base four comes from the list's `itemFields` schema
 * (e.g. `dimension`/`factor` on units, `minorUnits` on currencies, `color` on
 * a status list).
 */
export interface IListItem {
    key: string;
    label: string;
    symbol?: string;
    /** Inactive items stay valid for stored values but are rejected on authoring. */
    active?: boolean;
    [itemField: string]: unknown;
}

/**
 * A curated configuration list (`type: list`): platform/admin-owned structural
 * items, as opposed to vocabularies whose terms are runtime DATA. Core seeds
 * (units, currencies, countries, languages, timezones) are protected; admin
 * yml configs with the same `name` MERGE additively by item key — seeded items
 * may only be deactivated, never redefined.
 */
export interface IList {
    _hid?: string | Hid<"List">;
    type: "list";
    bundle: string | Hid<"Bundle">;
    name: string;
    label: string;
    /** Field definitions for list-specific item fields (variant B). Shorthand
     *  allowed: name/bundle/type are filled in from the map key and defaults. */
    itemFields?: { [fieldName: string]: { fieldType: string; [option: string]: unknown } };
    items: Array<IListItem>;
}
