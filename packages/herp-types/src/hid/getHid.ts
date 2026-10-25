/**
 * @file `getHid`: the plain hid string of a reference value in any of the shapes it reaches a
 * client or the API in (a hid string, a populated record, a `HerpId` of herp-types).
 */

/**
 * Extract a hid string out of any of the shapes a reference can land in:
 *   - bare hid string (`"Menu.xxx"`), returned as is
 *   - populated record with `_hid: "Menu.xxx"` (a `{ _hid }` `HerpId`)
 *   - populated record whose `_hid` is itself a populated record (recurses)
 *
 * Returns `""` for shapes that carry no extractable hid (`null`, `undefined`,
 * plain `{}`, numbers, any other object) — callers guard with
 * `getHid(x) || undefined` when "no hid" must be distinguished from an empty
 * string. A string is returned unchecked; `isHid` is the strict test of the shape.
 */
export function getHid(object: unknown): string {
    if (object === null || object === undefined) return "";
    if (typeof object === "string") return object;
    if (typeof object !== "object") return "";
    const obj = object as { _hid?: unknown };
    if (obj._hid !== undefined && obj._hid !== object) {
        // Recurse — `_hid` may itself be a string or a populated object
        // (e.g. a populated entity inside a form payload).
        const nested = getHid(obj._hid);
        if (nested) return nested;
    }
    return "";
}
