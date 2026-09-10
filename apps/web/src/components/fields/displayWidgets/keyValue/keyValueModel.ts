/**
 * Read-side model of a `keyValue` field value — the same map the input widget
 * edits (`inputWidgets/keyValue/FieldKeyValueDefault.tsx`): keys in insertion
 * order, values of any shape (the field's `items` may be `unknown`, as for an
 * asset's metadata). Shared by the display widget and the table/timeline
 * stringifier so both agree on what a value looks like as text.
 */

export type KeyValueMap = { [key: string]: unknown };

/** A plain object map (not an array, not null). */
export function isKeyValueMap(value: unknown): value is KeyValueMap {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The entries of a map in stored order; anything else has none. */
export function toKeyValueEntries(value: unknown): Array<[string, unknown]> {
    return isKeyValueMap(value) ? Object.entries(value) : [];
}

/** Whether an entry value needs rows of its own (a nested map, or a list
 *  containing maps) instead of a single line of text. */
export function isNestedKeyValue(value: unknown): boolean {
    if (isKeyValueMap(value)) return Object.keys(value).length > 0;
    return Array.isArray(value) && value.some((item) => isKeyValueMap(item) || Array.isArray(item));
}

/**
 * One line of text for an entry value. Scalars print as they are, lists of
 * scalars join with a comma, unset values print nothing, and any remaining
 * structure falls back to JSON so nothing ever reads `[object Object]`.
 */
export function stringifyKeyValueScalar(value: unknown): string {
    if (value === undefined || value === null) return '';
    if (Array.isArray(value) && !isNestedKeyValue(value)) {
        return value.map((item) => stringifyKeyValueScalar(item)).join(', ');
    }
    if (typeof value === 'object') {
        try {
            return JSON.stringify(value);
        } catch {
            return '';
        }
    }
    return String(value);
}

/** The whole map on one line: `key: value, key: value` — for table cells and
 *  timeline change lines. */
export function stringifyKeyValueMap(value: unknown): string {
    return toKeyValueEntries(value)
        .map(([key, entry]) => `${key}: ${stringifyKeyValueScalar(entry)}`)
        .join(', ');
}
