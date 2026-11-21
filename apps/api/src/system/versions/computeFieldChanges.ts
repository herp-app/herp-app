import _ from "lodash";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFieldChange } from "herp-types";

// The field-change "compact patch" shape (carries `before`, omitted when a
// side is absent) is shared with the frontend renderer — defined in
// herp-types. Re-exported so existing in-module imports keep working.
export type { IFieldChange };

/**
 * Fields that carry no timeline value — system bookkeeping and identity.
 * Changes to these are never emitted as content changes (the action itself
 * already records who/when).
 */
export const DEFAULT_IGNORED_PATHS: ReadonlySet<string> = new Set([
    "_hid",
    "type",
    "bundle",
    "entity",
    "tenant",
    "deleted",
    "createdAt",
    "createdBy",
    "updatedAt",
    "updatedBy",
]);

export interface IComputeFieldChangesOptions {
    /**
     * Top-level field paths to skip. Defaults to {@link DEFAULT_IGNORED_PATHS}.
     * Matching is by the first path segment, so passing "address" ignores the
     * whole subtree.
     */
    ignoredPaths?: ReadonlySet<string>;
    /**
     * Dotted paths of sensitive values the write changed. The content bus
     * removes such values from before and after and names them here instead
     * (see emitContentEvent); each becomes a value-free change
     * `{ path, redacted: true }`, so a password-only update still leaves a
     * version that says the password changed.
     */
    redactedPaths?: ReadonlyArray<string>;
}

/**
 * A value that is a populated reference: an object carrying an `_hid`. In
 * stored content a reference is a plain hid string; only populated reads
 * produce the object form. Either way the identity is the hid, so both are
 * normalised to the hid string before comparison.
 */
function isReferenceLike(value: unknown): value is { _hid: unknown } {
    if (
        typeof value !== "object" ||
        value === null ||
        Array.isArray(value) ||
        value instanceof Date ||
        !("_hid" in value)
    ) {
        return false;
    }
    // Embedded block/document VALUES carry instance hids too
    // (`Field_block_…`, `Field_document_…`) — those are containers to recurse
    // into, not references; their instance hid stays stable while the fields
    // inside change, so comparing by hid would swallow every inner edit.
    return !String((value as { _hid: unknown })._hid).startsWith("Field_");
}

/** Normalise a reference (string hid or populated `{_hid}` object) to its hid string. */
function referenceHid(value: { _hid: unknown }): string {
    return String((value as { _hid: unknown })._hid);
}

/**
 * A plain object we should recurse into (a sub-document), as opposed to a
 * reference, an array, a Date, or a scalar.
 */
function isPlainSubDocument(value: unknown): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        !(value instanceof Date) &&
        !isReferenceLike(value)
    );
}

/** True when a value is "present" (not undefined and not null). */
function isPresent(value: unknown): boolean {
    return value !== undefined && value !== null;
}

/**
 * Build a single {@link IFieldChange}, omitting `before`/`after` when that
 * side is absent so the renderer can tell set/cleared/changed apart.
 */
function makeChange(path: string, before: unknown, after: unknown): IFieldChange {
    const change: IFieldChange = { path };
    if (isPresent(before)) { change.before = before; }
    if (isPresent(after)) { change.after = after; }
    return change;
}

/**
 * Compare two leaf (non-recursed) values for equality. References compare by
 * hid; arrays and everything else fall back to deep equality (arrays are
 * treated as a scalar leaf for v1 — whole-array before/after, no per-index
 * diff).
 */
function leavesEqual(before: unknown, after: unknown): boolean {
    if (isReferenceLike(before) && isReferenceLike(after)) {
        return referenceHid(before) === referenceHid(after);
    }
    // A reference compared against its own stringified hid is unchanged.
    if (isReferenceLike(before) && typeof after === "string") {
        return referenceHid(before) === after;
    }
    if (typeof before === "string" && isReferenceLike(after)) {
        return before === referenceHid(after);
    }
    return _.isEqual(before, after);
}

function walk(before: unknown, after: unknown, path: string, out: IFieldChange[]): void {
    // Recurse only when BOTH sides are plain sub-documents; if one side became
    // a sub-document and the other was scalar/absent, that is a leaf change.
    if (isPlainSubDocument(before) && isPlainSubDocument(after)) {
        const keys = _.union(Object.keys(before), Object.keys(after));
        for (const key of keys) {
            const childPath = path ? `${path}.${key}` : key;
            walk(before[key], after[key], childPath, out);
        }
        return;
    }

    if (leavesEqual(before, after)) { return; }

    // Normalise references to their hid for the recorded value.
    const beforeVal = isReferenceLike(before) ? referenceHid(before) : before;
    const afterVal = isReferenceLike(after) ? referenceHid(after) : after;
    out.push(makeChange(path, beforeVal, afterVal));
}

/** Whether `path` is `parent` itself or lies below it. */
function isAtOrBelow(path: string, parent: string): boolean {
    return path === parent || path.startsWith(`${parent}.`);
}

/**
 * Compute the per-leaf diff between the old and new values of a content
 * document. One {@link IFieldChange} per changed leaf.
 *
 * - Scalars → `{path, before, after}` when not equal.
 * - References (hid string or populated `{_hid}`) → diffed by hid.
 * - Nested objects → recursed, one entry per changed leaf
 *   (so "address.city changed", not "address changed").
 * - Arrays → treated as a scalar leaf for v1 (whole-array before/after).
 * - Changed sensitive values (`options.redactedPaths`) → `{path, redacted: true}`,
 *   replacing any value entry at or below that path.
 *
 * System/identity fields ({@link DEFAULT_IGNORED_PATHS}) are skipped.
 */
export function computeFieldChanges(
    before: IValues | undefined,
    after: IValues | undefined,
    options?: IComputeFieldChangesOptions,
): IFieldChange[] {
    const ignored = options?.ignoredPaths ?? DEFAULT_IGNORED_PATHS;
    const beforeObj = (before ?? {}) as Record<string, unknown>;
    const afterObj = (after ?? {}) as Record<string, unknown>;

    const out: IFieldChange[] = [];
    const keys = _.union(Object.keys(beforeObj), Object.keys(afterObj));
    for (const key of keys) {
        if (ignored.has(key)) { continue; }
        walk(beforeObj[key], afterObj[key], key, out);
    }

    const redacted = _.uniq(options?.redactedPaths ?? []).filter((path) => !ignored.has(path.split(".")[0]));
    if (redacted.length === 0) {
        return out;
    }
    // The values are stripped before they get here; should one still be present, the redacted
    // entry replaces it, so no value of a sensitive field is ever written into the history.
    const withoutValues = out.filter((change) => !redacted.some((path) => isAtOrBelow(change.path, path)));
    const redactedChanges: IFieldChange[] = redacted.map((path) => ({ path, redacted: true }));
    return [...withoutValues, ...redactedChanges];
}
