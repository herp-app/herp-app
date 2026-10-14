import type { IFieldChange } from "herp-types";
import _ from "lodash";
import { isQueryablePath } from "./guardedEntities.js";

/**
 * A record's history (the version list, a reconstructed snapshot, the timeline) shown as its reader
 * may see it: ContentResolver.historyReaderFor decides which records and fields that is; the change
 * list of a version is redacted here.
 */

/**
 * The change list of a history entry (a version's JSON-encoded `changes`) as the viewer may see
 * it: a change at or below a hidden field (one the reader may not read) keeps its path and loses both
 * values, like a credential change (`redacted: true`). Anything that is not a change list comes
 * back as it is.
 */
export function redactHistoryChanges(changes: unknown, hidden: ReadonlyArray<string>): unknown {
    if (hidden.length === 0 || typeof changes !== "string") {
        return changes;
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(changes);
    } catch {
        return changes;
    }
    if (!Array.isArray(parsed)) {
        return changes;
    }
    let changed = false;
    const redacted = parsed.map((entry: unknown) => {
        const path = _.isPlainObject(entry) ? (entry as { path?: unknown }).path : undefined;
        // The same test as for a query: a path stays clear of the hidden fields unless it names
        // one of them, a value below one, or a document above one.
        if (typeof path !== "string" || isQueryablePath(path, hidden)) {
            return entry;
        }
        changed = true;
        const change: IFieldChange = { path, redacted: true };
        return change;
    });
    return changed ? JSON.stringify(redacted) : changes;
}
