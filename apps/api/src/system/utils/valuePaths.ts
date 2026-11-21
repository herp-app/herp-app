import type { IValues } from "../fields/BaseCollection.js";
import type { FieldPath } from "../schemas/ISchema.js";
import _ from "lodash";

/**
 * @file Paths into content values: a schema path expanded against the values it describes, and
 * copies of values with paths removed or set. The copies are copy-on-write: only the containers
 * along a path are copied, so the input is never mutated and every untouched branch is shared with
 * it. Also whether a value holds a populated record anywhere in it (holdsRecord), for the walks that
 * stop at MAX_VALUE_DEPTH, and setting a value at a path in the shape of the values it is rebuilt
 * from (setInShapeOf), so a keyValue key that looks like a number never makes a list.
 */

/** Walks over content values stop below this depth: values are trees, not graphs. */
export const MAX_VALUE_DEPTH = 32;

/** Arrays and plain documents; leaves such as dates, ids and buffers are not walked into. */
export function isWalkable(value: unknown): value is Record<string, unknown> | unknown[] {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    if (Array.isArray(value)) {
        return true;
    }
    // The common case first, cheaply: a document of this realm. Then `_.isPlainObject`, not a
    // prototype comparison alone: values can come from another realm (the driver, a vm context)
    // whose Object.prototype is a different object.
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null || _.isPlainObject(value);
}

/**
 * Whether `value` holds a document with a `_hid` anywhere in it, itself included: a populated
 * record. The walks that stop at MAX_VALUE_DEPTH ask it for what lies below: such a part is left
 * out, since its fields were never judged, while a plain value is kept as it is. Without recursion,
 * so a value of any depth is scanned; each document or list is looked at once. The items are pushed
 * one by one: a spread passes each item as an argument on the stack, and a list of 125,000 items
 * or more threw a RangeError, so one stored value failed every read of the record's list.
 */
export function holdsRecord(value: unknown): boolean {
    const seen = new Set<object>();
    const pending: Array<unknown> = [value];
    while (pending.length > 0) {
        const node = pending.pop();
        if (!isWalkable(node) || seen.has(node)) {
            continue;
        }
        seen.add(node);
        if (Array.isArray(node)) {
            for (const item of node) {
                pending.push(item);
            }
            continue;
        }
        if (node._hid !== undefined && node._hid !== null) {
            return true;
        }
        for (const child of Object.values(node)) {
            pending.push(child);
        }
    }
    return false;
}

/**
 * Turns a schema path into the concrete paths present in `node`, stepping through arrays by index,
 * and appends them to `out` behind `prefix`. A path into a `multiple` carries no index; here every
 * item gets its own path.
 */
export function expandPath(node: unknown, path: FieldPath, prefix: FieldPath, out: FieldPath[]): void {
    if (!isWalkable(node)) {
        return;
    }
    if (Array.isArray(node)) {
        node.forEach((item, index) => expandPath(item, path, [...prefix, String(index)], out));
        return;
    }
    const [head, ...rest] = path;
    if (!Object.prototype.hasOwnProperty.call(node, head)) {
        return;
    }
    if (rest.length === 0) {
        out.push([...prefix, head]);
        return;
    }
    expandPath(node[head], rest, [...prefix, head], out);
}

/**
 * A copy of `node` without the value at `path`; only the containers along the path are copied. An
 * array item itself is never removed, which would leave a hole in the list: a path that ends at an
 * index changes nothing.
 */
function withoutPath(node: unknown, path: FieldPath): unknown {
    if (!isWalkable(node) || path.length === 0) {
        return node;
    }
    const [head, ...rest] = path;
    if (Array.isArray(node)) {
        const index = Number(head);
        if (!Number.isInteger(index) || index < 0 || index >= node.length || rest.length === 0) {
            return node;
        }
        const copy = node.slice();
        copy[index] = withoutPath(node[index], rest);
        return copy;
    }
    if (!Object.prototype.hasOwnProperty.call(node, head)) {
        return node;
    }
    const copy: Record<string, unknown> = { ...node };
    if (rest.length === 0) {
        delete copy[head];
    } else {
        copy[head] = withoutPath(node[head], rest);
    }
    return copy;
}

/**
 * `values` without the values at `paths` (see `withoutPath`). Copy-on-write: when none of the paths
 * is present, the same object comes back.
 */
export function withoutPaths<T extends IValues>(values: T, paths: ReadonlyArray<FieldPath>): T {
    let output: unknown = values;
    for (const path of paths) {
        output = withoutPath(output, path);
    }
    return output as T;
}

/**
 * Sets `value` at `path` in `target`, in place, and makes each container that is missing on the way
 * in the shape `source` has at the same prefix: a list only where `source` holds a list there, a
 * document everywhere else. It replaces `_.set` where values are rebuilt from the paths of a value
 * walk: `_.set` makes a list for every key that looks like a number, so a keyValue entry keyed
 * "100" turned the keyValue into a list of 101 items and lost its other entries. `sourcePath` is
 * where the value sits in `source`, when `path` renames a part of it (same length).
 */
export function setInShapeOf(target: Record<string, unknown>, path: FieldPath, value: unknown, source: unknown, sourcePath: FieldPath = path): void {
    let container: Record<string, unknown> = target;
    let shape: unknown = source;
    for (let index = 0; index < path.length; index += 1) {
        const key = String(path[index]);
        if (index === path.length - 1) {
            container[key] = value;
            return;
        }
        shape = isWalkable(shape) ? (shape as Record<string, unknown>)[String(sourcePath[index])] : undefined;
        const next = container[key];
        if (next !== null && typeof next === "object") {
            container = next as Record<string, unknown>;
            continue;
        }
        const made: Record<string, unknown> = Array.isArray(shape) ? [] as unknown as Record<string, unknown> : {};
        container[key] = made;
        container = made;
    }
}

/** `container` with `value` at `path`; only the containers along the path are copied, the input is never mutated. */
export function withValueAt(container: unknown, path: FieldPath, value: unknown): unknown {
    if (path.length === 0) {
        return value;
    }
    const [position, ...rest] = path;
    if (Array.isArray(container)) {
        const copy = [...container];
        copy[Number(position)] = withValueAt(container[Number(position)], rest, value);
        return copy;
    }
    const record = (container && typeof container === "object" ? container : {}) as Record<string, unknown>;
    return { ...record, [position]: withValueAt(record[position], rest, value) };
}
