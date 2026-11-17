import _ from "lodash";

/**
 * @file Value helpers shared by the list nodes (New list, Add to list, Remove from list): when two
 * list items count as the same item, what an empty item is, how a list or items input becomes an
 * array, how an `index` input is read and counted from the end, and the strict readers of the
 * node settings. Pure functions — nothing here mutates its arguments.
 */

/** The identity a list item is compared by: a string is its own identity, a record (an object
 *  carrying a string `_hid`, e.g. a populated reference) is identified by its hid. Undefined for
 *  every other value. */
function identityOf(value: unknown): string | undefined {
    if (typeof value === "string") { return value; }
    if (_.isPlainObject(value)) {
        const hid = (value as { _hid?: unknown })._hid;
        if (typeof hid === "string") { return hid; }
    }
    return undefined;
}

/**
 * True when two list items are the same item:
 *   - strings, numbers and booleans by value (`"5"` and `5` differ),
 *   - objects carrying a string `_hid` by that hid — and a hid string equals the record it names,
 *     so a populated record and its plain hid count as one item,
 *   - every other object or array by deep equality.
 */
export function sameListItem(a: unknown, b: unknown): boolean {
    const identityA = identityOf(a);
    const identityB = identityOf(b);
    if (identityA !== undefined || identityB !== undefined) { return identityA === identityB; }
    return _.isEqual(a, b);
}

/** True when `list` holds an item that is the same as `item` (see {@link sameListItem}). */
export function listIncludes(list: readonly unknown[], item: unknown): boolean {
    return list.some((entry) => sameListItem(entry, item));
}

/** Empty item: undefined (e.g. a pill that resolved to nothing), null or empty text. */
export function isEmptyListItem(value: unknown): boolean {
    return value === undefined || value === null || value === "";
}

/** A `list` input as a fresh array: absent or empty = empty list, an array is copied, any other
 *  value is a one-item list. */
export function listInput(raw: unknown): unknown[] {
    if (Array.isArray(raw)) { return [...raw]; }
    return isEmptyListItem(raw) ? [] : [raw];
}

/** An `items` input as a fresh array: absent = no items, a list gives its items one by one (an
 *  item that is itself a list stays one item), any other value — null included — is one item. */
export function itemsInput(raw: unknown): unknown[] {
    if (raw === undefined) { return []; }
    return Array.isArray(raw) ? [...raw] : [raw];
}

/** The items to add or remove: as {@link itemsInput}, but a row holding a list gives that list's
 *  items — a pill to a list (a Find references node's hids) in one row adds its records, not a list
 *  inside the list. One level only. */
export function spreadItemsInput(raw: unknown): unknown[] {
    return itemsInput(raw).flatMap((item) => (Array.isArray(item) ? [...item] : [item]));
}

/** The items that are not yet in `list` and not repeated among themselves, in their order —
 *  "merge without duplicates". The list's own duplicates are not touched. */
export function newListItems(list: readonly unknown[], items: readonly unknown[]): unknown[] {
    const accepted: unknown[] = [];
    for (const item of items) {
        if (listIncludes(list, item) || listIncludes(accepted, item)) { continue; }
        accepted.push(item);
    }
    return accepted;
}

/** The required whole-number `index` input (a number or numeric text); throws a node-specific
 *  message when it is absent or not a whole number. */
export function requiredListIndex(nodeLabel: string, raw: unknown, purpose: string): number {
    if (isEmptyListItem(raw)) { throw new Error(`${nodeLabel} requires an \`index\` input ${purpose}`); }
    const index = typeof raw === "string" && /^\s*-?\d+\s*$/.test(raw) ? Number(raw) : raw;
    if (typeof index !== "number" || !Number.isInteger(index)) {
        throw new Error(`${nodeLabel} input \`index\` must be a whole number (got ${JSON.stringify(raw)})`);
    }
    return index;
}

/** A boolean setting of the node config: absent = `fallback`, anything but true/false throws. */
export function booleanSetting(nodeLabel: string, config: Record<string, unknown>, key: string, fallback: boolean): boolean {
    const value = config[key];
    if (value === undefined || value === null) { return fallback; }
    if (typeof value !== "boolean") { throw new Error(`${nodeLabel} setting \`${key}\` must be true or false`); }
    return value;
}

/** A choice setting of the node config: absent = `fallback`, a value outside `choices` throws. */
export function choiceSetting<T extends string>(nodeLabel: string, config: Record<string, unknown>, key: string, choices: readonly T[], fallback: T): T {
    const value = config[key];
    if (value === undefined || value === null || value === "") { return fallback; }
    if (typeof value === "string" && (choices as readonly string[]).includes(value)) { return value as T; }
    throw new Error(`${nodeLabel} setting \`${key}\` must be one of ${choices.join(", ")} (got ${JSON.stringify(value)})`);
}

/** A position in a list of `length` items: a negative index counts from the end (-1 = the last
 *  item). The result may lie outside the list — callers clamp or reject it. */
export function fromEnd(index: number, length: number): number {
    return index < 0 ? length + index : index;
}
