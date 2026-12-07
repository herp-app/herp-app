import type { IValues } from "../fields/BaseCollection.js";

/**
 * @file toJsonValues: a copy of values the way JSON sends them over the wire. Dates become ISO
 * strings and undefined keys go away. Use it before a JSON patch compare, because fast-json-patch
 * does not know Date and diffs a date against a string one character at a time.
 */

/** Copy of the values as JSON gives them. Undefined or null gives an empty object. */
export function toJsonValues(values: IValues | undefined | null): IValues {
    if (values === undefined || values === null) {
        return {};
    }
    return JSON.parse(JSON.stringify(values)) as IValues;
}
