import type { IValues } from "../fields/BaseCollection.js";
import type { FieldPath } from "../schemas/ISchema.js";
import _ from "lodash";

/**
 * Paths into content values: a schema path expanded against the values it describes, and copies of
 * values with paths removed or set. The copies are copy-on-write: only the containers along a path
 * are copied, so the input is never mutated and every untouched branch is shared with it.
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
