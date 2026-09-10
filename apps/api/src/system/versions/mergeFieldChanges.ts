import _ from "lodash";
import type { IFieldChange } from "herp-types";

/**
 * Fold the diff of a squashed (older) version into the diff of the version
 * that replaces it, so the survivor describes the whole squashed edit.
 *
 * The two diffs are contiguous — the older version's `after` state is the
 * newer one's `before` state — which makes the merge per path trivial:
 * `before` comes from whichever version touched the path first, `after` from
 * whichever touched it last. A path only the older diff carries is still
 * changed (the newer save left it alone); a path edited and then reverted
 * within the window nets out and is dropped, exactly as one diff over both
 * states would render it.
 */
export function mergeFieldChanges(older: IFieldChange[], newer: IFieldChange[]): IFieldChange[] {
    const byPath = new Map<string, IFieldChange>();
    for (const change of older) {
        byPath.set(change.path, { ...change });
    }
    for (const change of newer) {
        const previous = byPath.get(change.path);
        if (!previous) {
            byPath.set(change.path, { ...change });
            continue;
        }
        const merged: IFieldChange = { path: change.path };
        if ("before" in previous) merged.before = previous.before;
        if ("after" in change) merged.after = change.after;
        byPath.set(change.path, merged);
    }
    return [...byPath.values()].filter((change) => !_.isEqual(change.before, change.after));
}
