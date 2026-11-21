import type { IField } from "../../../../fields/Field.js";
import { field } from "../nodeFields.js";

/**
 * @file Schema fields shared by the list nodes: the `list` input (starts as a pill), the `items`
 * input (values or pills, one per row), the "Leave out empty items" switch and the `list`/`count`
 * outputs later nodes pick. Field names stay unique per schema, so the name-derived hids do too.
 */

/** The palette sub-group of the list nodes (collapsible heading inside "data"). */
export const LIST_SUB_GROUP = "Lists";

/** The `list` input of Add to list / Remove from list. Typed as a list (unknown items) so the
 *  pill picker offers list fields; `expressions` makes the form start in pill mode — the list is
 *  practically always a binding (e.g. a record's list field or an earlier list node). */
export function listInputField(description: string): IField {
    return field("list", "multiple", "List", {
        optional: true,
        description,
        items: field("listItem", "unknown", "Item", { optional: true }),
        expressions: { mode: "store", allowed: ["context"] },
    });
}

/** The `items` input: one row per value or pill — or the whole field bound to a list. */
export function itemsInputField(description: string): IField {
    return field("items", "multiple", "Items", {
        optional: true,
        description,
        items: field("item", "unknown", "Item", { optional: true }),
    });
}

/** The `index` input of the positional operations. */
export function indexInputField(description: string): IField {
    return field("index", "number", "Index", { optional: true, description });
}

/** The "Leave out empty items" switch (on unless switched off). */
export function dropEmptyConfigField(): IField {
    return field("dropEmpty", "boolean", "Leave out empty items", {
        optional: true,
        description: "On (default): empty items — nothing, null or empty text, e.g. the result of a Find node that "
            + "found nothing — are left out",
    });
}

/** The resulting `list` output — a whole list a later node takes from one pill. */
export function listOutputField(): IField {
    return field("list", "multiple", "List", {
        description: "The resulting list",
        items: field("item", "unknown", "Item", { optional: true }),
    });
}

/** The `count` output: how many items the resulting list holds. */
export function countOutputField(): IField {
    return field("count", "number", "Count", { description: "Number of items in the resulting list" });
}
