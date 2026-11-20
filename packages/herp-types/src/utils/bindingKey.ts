import type { IBindingTarget } from "../IBindings.js";

/**
 * @file The key format of a bindings map — a `keyValue` field whose keys name a field inside a
 * sibling structure and whose values are expressions. A structure with lists keys a binding as
 * `<unit>/<path>`: the unit is an item of the last list, named by its stable id (`Item.…`) or by
 * its position, one index per list level (`0.1`); the path is the dot path inside that item, the
 * block key first for a block (`size.width`). A structure without a list keys it by the path
 * alone. One format for the web's bindings widget, which writes the keys, and every app that
 * applies them (the calculator's `templateBindings` are this format).
 */

const POSITION = /^\d+(\.\d+)*$/;

/** A dot path from a key's path part (slashes read as dots); undefined when a segment is empty or reserved. */
function pathOf(raw: string): string | undefined {
    const segments = raw.replace(/\//g, ".").split(".");
    if (segments.some((segment) => segment.length === 0 || segment === "_hid")) return undefined;
    return segments.join(".");
}

/**
 * A binding key → its target, for a structure with `levels` lists on the way to its units.
 * Undefined for a key that cannot name a field of such a structure.
 */
export function parseBindingKey(key: string, levels: number): IBindingTarget | undefined {
    if (levels <= 0) {
        const path = pathOf(key);
        return path ? { path } : undefined;
    }
    const separator = key.indexOf("/");
    if (separator <= 0) return undefined;
    const unit = key.slice(0, separator);
    const path = pathOf(key.slice(separator + 1));
    if (!path) return undefined;
    if (POSITION.test(unit)) {
        const indices = unit.split(".").map(Number);
        return indices.length === levels ? { indices, path } : undefined;
    }
    return { itemId: unit, path };
}

/** A target → its binding key; the stable id wins over the position. */
export function bindingKeyOf(target: IBindingTarget): string {
    if (target.itemId) return `${target.itemId}/${target.path}`;
    if (target.indices && target.indices.length > 0) return `${target.indices.join(".")}/${target.path}`;
    return target.path;
}

/**
 * The bindings of a stored map as `[key, expression]` pairs. The map's own `_hid`, removed
 * entries (`null`) and empty expressions are no bindings.
 */
export function bindingEntriesOf(map: unknown): Array<[string, string]> {
    if (typeof map !== "object" || map === null || Array.isArray(map)) return [];
    return Object.entries(map as Record<string, unknown>)
        .filter((entry): entry is [string, string] => entry[0] !== "_hid" && typeof entry[1] === "string" && entry[1].trim() !== "");
}
