import type { Hid } from "./hid/index.js";

/**
 * @file The list config contract: curated configuration lists such as units, currencies and
 * countries, their items, and the measure dimensions that units belong to.
 */

/**
 * Dimensions the platform can convert within. A unit converts to the base unit of its dimension
 * by its `factor`. There is no conversion across dimensions. Currency has no factors on purpose,
 * because exchange rates change over time.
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
    /** Field definitions for list-specific item fields. Shorthand
     *  allowed: name/bundle/type are filled in from the map key and defaults. */
    itemFields?: { [fieldName: string]: { fieldType: string; [option: string]: unknown } };
    items: Array<IListItem>;
}
