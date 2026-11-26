import type { HerpId, IEntity, IField, IFilter, IFilterFields } from "herp-types";
import { getHid } from "../../utils/helper";

/**
 * @file Small helpers to build the query of a view. They say if a stored filter holds a condition,
 * put a condition as its own `$and` branch, and find the key of a configured field in its entity.
 * The view provider, the window query and the table use them. Planner and calendar need only
 * `andBranch` and `fieldKeyOf`, their arrival loads after every update anyway. This file
 * has no React and no components, so every view file can import it.
 */

/** Whether a serialized filter holds at least one condition. Text that is no filter holds none. */
export function hasFilterConditions(serialized: string | undefined): boolean {
    if (!serialized) return false;
    try {
        const filter = JSON.parse(serialized) as IFilter | undefined;
        return !!filter && typeof filter === "object" && Object.keys(filter.fields ?? {}).length > 0;
    } catch {
        return false;
    }
}

/**
 * A whole filter has a text `_hid` and `fields`. In plain fields a condition on `_hid` is an object,
 * so plain fields never look like a filter.
 */
function isFilter(condition: IFilter | IFilterFields): condition is IFilter {
    return typeof condition._hid === "string" && "fields" in condition;
}

/**
 * Puts a condition as its own branch under `$and`. `mergeFilters` mixes two conditions on the same
 * field into one object and joins two `$or` groups into one `$or`. A branch under `$and` is only
 * appended, so it never replaces or widens a condition of the other filters. It takes a whole filter
 * or only its fields. An empty condition gives undefined.
 */
export function andBranch(condition: IFilter | IFilterFields | undefined): IFilter | undefined {
    if (!condition) return undefined;
    const fields = isFilter(condition) ? condition.fields : condition;
    if (!fields || Object.keys(fields).length === 0) return undefined;
    return { _hid: "", fields: { $and: [fields] } };
}

/**
 * The key of a configured field in its entity. A view config holds the field, but a filter, a sort
 * or a populate needs the key the entity keeps it under. The fields match by hid first, like the
 * server does, because two fields can have the same name. A field of the entity can be a populated
 * object or only its hid. Without a hid match the fields match by name, the first match wins.
 * Without any match the name of the field is the key.
 */
export function fieldKeyOf(
    entity: Partial<Pick<IEntity, "fields">> | undefined,
    field: Pick<IField, "name"> & { _hid?: HerpId },
): string {
    const entries = Object.entries(entity?.fields ?? {});
    const hid = getHid(field._hid);
    const byHid = hid ? entries.find(([, candidate]) => getHid(candidate) === hid) : undefined;
    const found = byHid ?? entries.find(([, candidate]) => candidate?.name === field.name);
    return found?.[0] ?? field.name;
}
