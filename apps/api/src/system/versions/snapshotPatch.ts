import jsonPatch from "fast-json-patch";
import type { IValues } from "../fields/BaseCollection.js";

/**
 * RFC-6902 helpers over version snapshots, built on the `fast-json-patch`
 * library already used across the project (SharedDocument, collaboration).
 *
 * The light-history `changes` (see computeFieldChanges) is a display-oriented
 * compact diff. These helpers are the reconstruction-oriented counterpart:
 * a standard, interoperable patch between two full snapshots that can be
 * applied forward to reconstruct one version from another.
 */

export type JsonPatch = ReturnType<typeof jsonPatch.compare>;

/** Standard RFC-6902 patch transforming snapshot `before` into `after`. */
export function compareSnapshots(before: IValues | undefined, after: IValues | undefined): JsonPatch {
    return jsonPatch.compare(before ?? {}, after ?? {});
}

/**
 * Apply an RFC-6902 patch to a snapshot, returning a new document (the input
 * is not mutated). Used to reconstruct a target version from a base snapshot
 * plus a patch.
 */
export function applySnapshotPatch(base: IValues | undefined, patch: JsonPatch): IValues {
    const clone = jsonPatch.deepClone(base ?? {}) as IValues;
    return jsonPatch.applyPatch(clone, patch, /*validate*/ false, /*mutate*/ false).newDocument as IValues;
}
