import type { EnumerationItemInput, IEnumerationItem } from "../fields/IFieldEnumeration.js";

/**
 * @file Reading the items of an enumeration in both shapes configurations write: the item document
 * `{ label, color, icon, … }` and the label shorthand (`key: Label`). Core, web and apps read items
 * only through these helpers, so the shorthand stays valid everywhere.
 */

/** Something that carries enumeration items, e.g. an enumeration field definition. */
export interface EnumerationItemsHolder {
    items?: { [key: string]: EnumerationItemInput } | null;
}

/** One item as its document; the shorthand label becomes `{ label }`, anything else `undefined`. */
export function toEnumerationItem(item: unknown): IEnumerationItem | undefined {
    if (typeof item === "string") {
        return { label: item };
    }
    if (item !== null && typeof item === "object" && !Array.isArray(item) && typeof (item as { label?: unknown }).label === "string") {
        return item as IEnumerationItem;
    }
    return undefined;
}

/** Every item of the holder as a document, keyed as given; items of no known shape are left out. */
export function enumerationItems(holder: EnumerationItemsHolder | null | undefined): { [key: string]: IEnumerationItem } {
    const out: { [key: string]: IEnumerationItem } = {};
    for (const [key, item] of Object.entries(holder?.items ?? {})) {
        const normalized = toEnumerationItem(item);
        if (normalized) {
            out[key] = normalized;
        }
    }
    return out;
}

/** The item of `key` as a document, or `undefined` when the key is not one of the items. */
export function enumerationItem(holder: EnumerationItemsHolder | null | undefined, key: string | null | undefined): IEnumerationItem | undefined {
    if (key === null || key === undefined || !holder?.items || !Object.prototype.hasOwnProperty.call(holder.items, key)) {
        return undefined;
    }
    return toEnumerationItem(holder.items[key]);
}

/** The label of `key`, or `undefined` when the key is not one of the items. */
export function enumerationItemLabel(holder: EnumerationItemsHolder | null | undefined, key: string | null | undefined): string | undefined {
    return enumerationItem(holder, key)?.label;
}
