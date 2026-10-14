import type { IFieldChange } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { IGuardViewer } from "./guardedEntities.js";
import _ from "lodash";
import ContentService from "../content/ContentService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { canSeeRow, hiddenFieldsByHid, isPrivileged, isQueryablePath, ruleForHid } from "./guardedEntities.js";

/**
 * The guarded system entities (see guardedEntities) on the paths that show a row's history
 * rather than the row: the version list, a reconstructed snapshot and the timeline. Those paths
 * carry the parent row's hid, not the row, so the owner of an owner-scoped row is read from the
 * store here.
 */

/**
 * Whether the viewer may see the row a hid names: another user's api key or device session does
 * not exist for a viewer who is not privileged, and neither does its history. A row that cannot
 * be read (removed, or a malformed hid) counts as not visible on owner-scoped types; every hid of
 * a type that is not owner-scoped passes.
 */
export async function canSeeRowByHid(hid: string, viewer: IGuardViewer): Promise<boolean> {
    const rule = ruleForHid(hid);
    if (!rule || rule.rows === "all" || isPrivileged(rule, viewer)) {
        return true;
    }
    try {
        const [, bundleName, entityName] = new HerpId(hid).getType().split("__");
        const row = await ContentService.getInstance().getByNameAndId({ bundle: bundleName, entity: entityName, id: hid });
        const values = row?.values as IValues | undefined;
        return Boolean(values?._hid) && canSeeRow(rule, viewer, values as IValues);
    } catch {
        return false;
    }
}

/**
 * The hids among `hids` whose rows the viewer may see (see `canSeeRowByHid`), each distinct hid
 * judged once.
 */
export async function visibleRowHids(hids: ReadonlyArray<string>, viewer: IGuardViewer): Promise<Set<string>> {
    const visible = new Set<string>();
    for (const hid of new Set(hids)) {
        if (await canSeeRowByHid(hid, viewer)) {
            visible.add(hid);
        }
    }
    return visible;
}

/**
 * The change list of a history entry (a version's JSON-encoded `changes`) as the viewer may see
 * it: a change at or below a hidden field (see `hiddenFieldsByHid`) keeps its path and loses both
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

/**
 * A version record of a row as the viewer may see it: a change to a field the viewer may not read
 * on that row (another user's roles, the permissions of a role) keeps its path and loses its
 * values (see `redactHistoryChanges`). Copy-on-write; anything else comes back as it is.
 */
export function projectVersionFor<T extends object>(version: T, viewer: IGuardViewer): T {
    const record = version as { parent?: unknown; changes?: unknown };
    const hidden = hiddenFieldsByHid(String(record.parent ?? ""), viewer);
    if (hidden.length === 0) {
        return version;
    }
    const changes = redactHistoryChanges(record.changes, hidden);
    return changes === record.changes ? version : { ...version, changes };
}
