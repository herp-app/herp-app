import { mountChildPlaceOf, mountNodeKindOf, type MountNodeKind, type MountPath, type MountPlace } from "../mounts/mountTree.js";
import type { IMountChild } from "../types.js";

/**
 * @file The tree operations of the folder editor: which kinds may be added below a node, where a
 * copied node may be pasted, the blank node of each kind, and adding, removing, moving, patching and replacing a node by its path. Each
 * returns a new tree and leaves the one it got as it was, so the widget can write the result as the
 * new value. The open folders of the tree view are kept as keys (a path joined with dots); the key
 * helpers name the folders with subfolders and the ancestors of a folder, and carry the keys along
 * when a folder moves or is removed, so the right folders stay open.
 */

/** The kinds the resolver can use in each place, in the order the editor offers them. */
const KINDS_BY_PLACE: Record<MountPlace, Array<MountNodeKind>> = {
    top: ["static", "entity"],
    outside: ["static", "entity", "loop"],
    record: ["reference", "items", "asset", "dynamicAssets", "entity", "static", "loop"],
    files: [],
};

/** The kinds that may be added below the node at a path (the empty path is the top). */
export function allowedChildKinds(mounts: ReadonlyArray<IMountChild>, parentPath: MountPath): Array<MountNodeKind> {
    return KINDS_BY_PLACE[mountChildPlaceOf(mounts, parentPath)];
}

/** Whether a copied node, with what is below it, may be pasted below the node at `parentPath`. */
export function canPasteAt(mounts: ReadonlyArray<IMountChild>, parentPath: MountPath, node: IMountChild): boolean {
    return allowedChildKinds(mounts, parentPath).includes(mountNodeKindOf(node));
}

/** A blank node of a kind: its kind key set but empty, so the editor knows what it is. */
export function newMountNode(kind: MountNodeKind, place: MountPlace): IMountChild {
    const named = place === "top" ? { name: "", label: "" } : { label: "" };
    switch (kind) {
        case "static":
            return named;
        case "entity":
            return { ...named, entity: "" };
        case "loop":
            return { list: [], children: [] };
        default:
            return { [kind]: "" };
    }
}

/** The tree with the children list at `parentPath` replaced by what `change` makes of it. */
function changeChildren(
    mounts: ReadonlyArray<IMountChild>,
    parentPath: MountPath,
    change: (children: ReadonlyArray<IMountChild>) => Array<IMountChild>,
): Array<IMountChild> {
    if (parentPath.length === 0) {
        return change(mounts);
    }
    const [index, ...rest] = parentPath;
    return mounts.map((node, position) =>
        position === index ? { ...node, children: changeChildren(node.children ?? [], rest, change) } : node,
    );
}

/** Appends a node below the node at `parentPath` (the top for the empty path). */
export function addMountNode(mounts: ReadonlyArray<IMountChild>, parentPath: MountPath, node: IMountChild): { mounts: Array<IMountChild>; path: Array<number> } {
    let index = 0;
    const next = changeChildren(mounts, parentPath, (children) => {
        index = children.length;
        return [...children, node];
    });
    return { mounts: next, path: [...parentPath, index] };
}

/** Removes the node at a path, with what is below it. */
export function removeMountNode(mounts: ReadonlyArray<IMountChild>, path: MountPath): Array<IMountChild> {
    const index = path[path.length - 1];
    return changeChildren(mounts, path.slice(0, -1), (children) => children.filter((_node, position) => position !== index));
}

/** Swaps a node with its neighbour before (-1) or after (1). At the edge the tree stays the same. */
export function moveMountNode(
    mounts: ReadonlyArray<IMountChild>,
    path: MountPath,
    delta: -1 | 1,
): { mounts: ReadonlyArray<IMountChild>; path: Array<number> } {
    const parentPath = path.slice(0, -1);
    const index = path[path.length - 1];
    const target = index + delta;
    let moved = false;
    const next = changeChildren(mounts, parentPath, (children) => {
        if (target < 0 || target >= children.length) {
            return [...children];
        }
        moved = true;
        const swapped = [...children];
        [swapped[index], swapped[target]] = [swapped[target], swapped[index]];
        return swapped;
    });
    return moved ? { mounts: next, path: [...parentPath, target] } : { mounts, path: [...path] };
}

/** Replaces the node at a path. */
export function replaceMountNode(mounts: ReadonlyArray<IMountChild>, path: MountPath, node: IMountChild): Array<IMountChild> {
    const index = path[path.length - 1];
    return changeChildren(mounts, path.slice(0, -1), (children) => children.map((current, position) => (position === index ? node : current)));
}

/** Sets keys of the node at a path; a key set to undefined is removed. The children stay. */
export function patchMountNode(mounts: ReadonlyArray<IMountChild>, path: MountPath, patch: Partial<IMountChild>): Array<IMountChild> {
    const index = path[path.length - 1];
    return changeChildren(mounts, path.slice(0, -1), (children) => children.map((current, position) => {
        if (position !== index) {
            return current;
        }
        const merged: Record<string, unknown> = { ...current, ...patch };
        for (const [key, value] of Object.entries(patch)) {
            if (value === undefined) {
                delete merged[key];
            }
        }
        return merged as IMountChild;
    }));
}

/** The key of a path: its indexes joined with dots. */
export const pathKey = (path: MountPath): string => path.join(".");

/** Whether `key` is the key of `prefix` or of a folder below it. */
const isAtOrBelow = (key: string, prefix: string): boolean => key === prefix || key.startsWith(`${prefix}.`);

/** The keys of every folder that has subfolders. */
export function parentKeysOf(mounts: ReadonlyArray<IMountChild>, parentPath: Array<number> = []): Set<string> {
    const keys = new Set<string>();
    mounts.forEach((node, index) => {
        const path = [...parentPath, index];
        if (node.children?.length) {
            keys.add(pathKey(path));
            for (const key of parentKeysOf(node.children, path)) keys.add(key);
        }
    });
    return keys;
}

/** The keys of the folders above a path, the top first. */
export function ancestorKeysOf(path: MountPath): Array<string> {
    return path.slice(0, -1).map((_index, depth) => pathKey(path.slice(0, depth + 1)));
}

/** The keys after the folder at `path` changed places with its neighbour (moveMountNode). */
export function keysAfterMove(keys: ReadonlySet<string>, path: MountPath, delta: -1 | 1): Set<string> {
    const from = pathKey(path);
    const to = pathKey([...path.slice(0, -1), path[path.length - 1] + delta]);
    return new Set([...keys].map((key) => {
        if (isAtOrBelow(key, from)) return to + key.slice(from.length);
        if (isAtOrBelow(key, to)) return from + key.slice(to.length);
        return key;
    }));
}

/** The keys after the folder at `path` was removed: its own are gone, its later siblings move up. */
export function keysAfterRemove(keys: ReadonlySet<string>, path: MountPath): Set<string> {
    const removed = pathKey(path);
    const depth = path.length - 1;
    const parent = path.slice(0, -1);
    const next = new Set<string>();
    for (const key of keys) {
        if (isAtOrBelow(key, removed)) continue;
        const indexes = key.split(".").map(Number);
        const sameParent = indexes.length > depth && parent.every((index, position) => indexes[position] === index);
        if (sameParent && indexes[depth] > path[depth]) {
            indexes[depth] -= 1;
        }
        next.add(pathKey(indexes));
    }
    return next;
}
