import type { IPermission } from "herp-types";
import {
    IDENTITY_PERMISSION_SCHEMA,
    isAdministratorEntry,
    isAdministratorGrant,
    isIdentityEntry,
    specialFlagSchema,
} from "herp-types/utils";

/** A role's permission item: stored documents carry a hid, ones added in the widget do not yet. */
export interface IRolePermission {
    _hid?: string;
    label: string;
    type: IPermission["type"];
    schema: string;
    fields?: Array<string>;
    filter?: string;
    actions: Array<string>;
}

/**
 * Pure model behind the permission matrix widget: turns the registered
 * permission catalogue into grouped rows, reads a role's permission list
 * against those rows, and produces the next permission list on a toggle.
 *
 * A row is one registered (schema, fields) pair. Rows group by the first `__`
 * segment of their schema (`Content`, `Version`, …); the remaining segments
 * (bundle › entity) are the row's title. Field-restricted registrations
 * (`fields: [...]`) nest under the schema-level row of the same schema.
 *
 * PermissionChecker matches a role's schema as a prefix of the needed one, so
 * every level of a registered chain is grantable whether or not a resolver
 * registered it: `Content__his__order` implies the rows `Content` and
 * `Content__his`. Missing levels are derived, with the union of the actions
 * below them. A `Special` flag and identity management (`System__identity`)
 * have no levels above them: the core honours them only by their own name.
 */

export interface IRegisteredPermission {
    label: string;
    type: IPermission["type"];
    schema: string;
    fields?: Array<string>;
    actions: Array<string>;
}

export interface IMatrixRow {
    /** `schema` + field chain — unique per registered pair. */
    key: string;
    schema: string;
    /** `schema.split("__")` — `[0]` is the group. */
    segments: Array<string>;
    fields: Array<string>;
    label: string;
    /** Actions this registration knows — the row's usable columns. */
    actions: Array<string>;
    /** Field-restricted registrations of the same schema (schema-level rows only). */
    fieldRows: Array<IMatrixRow>;
    /** Other schema-level rows continue this schema: a grant here covers them all. */
    covering: boolean;
    /** No registration names this schema — the row exists because the role holds it
     *  (a regex wildcard such as `Content__his.*`, or a stale schema). */
    unregistered?: true;
}

export interface IMatrixGroup {
    key: string;
    rows: Array<IMatrixRow>;
}

export interface IPermissionMatrix {
    /** Union of all registered actions in display order. */
    columns: Array<string>;
    groups: Array<IMatrixGroup>;
}

/**
 * How a role holds an action on a row. A deny wins over an allow, as in
 * PermissionChecker, where a plain disallow of the same role switches the
 * access off again.
 */
export type CellState =
    /** A disallow that names exactly this row carries the action. */
    | "denied"
    /** A broader disallow (parent schema / regex / `all`) covers the action. */
    | "inheritedDenied"
    /** An allow that names exactly this row carries the action. */
    | "direct"
    /** Covered by a broader allow (parent schema / regex / `all`). */
    | "inherited"
    | "none";

export type GrantType = IPermission["type"];

export interface ICellSource {
    schema: string;
    actions: Array<string>;
}

/** Well-known actions first, everything else alphabetically behind them. */
const ACTION_ORDER = ["all", "create", "read", "update", "delete"];

export function rowKey(schema: string, fields: Array<string> | undefined): string {
    return `${schema}|${(fields ?? []).join(".")}`;
}

function sortActions(actions: Iterable<string>): Array<string> {
    return Array.from(actions).sort((a, b) => {
        const ia = ACTION_ORDER.indexOf(a);
        const ib = ACTION_ORDER.indexOf(b);
        if (ia !== -1 || ib !== -1) {
            return (ia === -1 ? ACTION_ORDER.length : ia) - (ib === -1 ? ACTION_ORDER.length : ib);
        }
        return a.localeCompare(b);
    });
}

export function buildMatrix(registered: Array<IRegisteredPermission>): IPermissionMatrix {
    const columns = new Set<string>();
    const rows = new Map<string, IMatrixRow>();

    for (const permission of registered) {
        if (permission.type !== "allow") continue;
        permission.actions.forEach((action) => columns.add(action));
        const fields = permission.fields ?? [];
        const key = rowKey(permission.schema, fields);
        const existing = rows.get(key);
        if (existing) {
            // The same pair registered twice (per action, or by two resolvers) merges its
            // actions; the label of one registration would misname the merged line.
            existing.actions = sortActions(new Set([...existing.actions, ...permission.actions]));
            if (existing.label !== permission.label) existing.label = `Permissions for ${permission.schema}`;
            continue;
        }
        rows.set(key, {
            key,
            schema: permission.schema,
            segments: permission.schema.split("__"),
            fields,
            label: permission.label,
            actions: sortActions(permission.actions),
            fieldRows: [],
            covering: false,
        });
    }

    // Every prefix of a registered schema is a grantable level of its own;
    // derive the ones nobody registered and let each prefix know the actions
    // of everything below it.
    for (const row of Array.from(rows.values())) {
        if (row.fields.length > 0) continue;
        // `Special` is a flag namespace, not a hierarchy: a bare `Special` grant would be
        // relevant to every check, so no level above a special flag is offered.
        if (row.segments[0] === "Special") continue;
        // Identity management is granted only by an entry on exactly its schema (see
        // `covers`), so a level above it would offer a grant that does not confer it.
        if (row.schema === IDENTITY_PERMISSION_SCHEMA) continue;
        for (let depth = 1; depth < row.segments.length; depth++) {
            const prefix = row.segments.slice(0, depth);
            const prefixSchema = prefix.join("__");
            const prefixKey = rowKey(prefixSchema, []);
            let parent = rows.get(prefixKey);
            if (!parent) {
                parent = {
                    key: prefixKey,
                    schema: prefixSchema,
                    segments: prefix,
                    fields: [],
                    label: `Permissions for everything under ${prefixSchema}`,
                    actions: [],
                    fieldRows: [],
                    covering: true,
                };
                rows.set(prefixKey, parent);
            }
            parent.covering = true;
            parent.actions = sortActions(new Set([...parent.actions, ...row.actions]));
        }
    }

    // Field-restricted rows hang under their schema-level row. A schema that
    // only has field-restricted registrations keeps them as top-level rows.
    const topLevel: Array<IMatrixRow> = [];
    for (const row of rows.values()) {
        if (row.fields.length === 0) {
            topLevel.push(row);
            continue;
        }
        const parent = rows.get(rowKey(row.schema, []));
        if (parent) parent.fieldRows.push(row);
        else topLevel.push(row);
    }
    const byTitle = (a: IMatrixRow, b: IMatrixRow) =>
        a.schema.localeCompare(b.schema) || a.fields.join(".").localeCompare(b.fields.join("."));
    topLevel.sort(byTitle);
    topLevel.forEach((row) => row.fieldRows.sort(byTitle));

    const groups = new Map<string, IMatrixGroup>();
    for (const row of topLevel) {
        const groupKey = row.segments[0];
        const group = groups.get(groupKey) ?? { key: groupKey, rows: [] };
        group.rows.push(row);
        groups.set(groupKey, group);
    }

    return {
        columns: sortActions(columns),
        groups: Array.from(groups.values()).sort((a, b) => a.key.localeCompare(b.key)),
    };
}

function sameFields(a: Array<string> | undefined, b: Array<string> | undefined): boolean {
    const left = a ?? [];
    const right = b ?? [];
    return left.length === right.length && left.every((value, index) => value === right[index]);
}

/**
 * The name PermissionChecker checks a row by. A `Special` row is a flag whose
 * fields spell the name (`["content", "createdFields"]` is
 * `Special__content__createdFields`, the literal app manifests declare); any
 * other row is checked by its schema.
 */
function checkedName(row: IMatrixRow): string {
    return row.schema === "Special" ? specialFlagSchema(row.fields) : row.schema;
}

/**
 * The permission names this row: same schema and field chain, any filter. A
 * `Special` flag is named by the flag its fields spell, so the stored shapes
 * `["content", "createdFields"]` and `["content.createdFields"]` are one line.
 */
export function namesRow(permission: IRolePermission, row: IMatrixRow): boolean {
    if (permission.schema === "Special" && row.schema === "Special") {
        return specialFlagSchema(permission.fields) === specialFlagSchema(row.fields);
    }
    return permission.schema === row.schema && sameFields(permission.fields, row.fields);
}

/**
 * A plain permission that names exactly this row and carries exactly this
 * filter (`""` is the unfiltered line). Filtered permissions of the same row
 * are separate lines: several may exist, differing only in their filter.
 */
export function isDirectFor(permission: IRolePermission, row: IMatrixRow, filter: string = ""): boolean {
    return namesRow(permission, row) && (permission.filter ?? "") === filter;
}

/**
 * Mirrors PermissionChecker's relevance rule. The administrator grant covers
 * everything while it is allowed and nothing once it is denied; like the
 * core, it ignores a filter stored on it. Any other `Special` permission is a
 * flag: it covers only the rows checked by the same flag name (the `Special`
 * row and the flat `Special__…` row of one override) and is never a pattern
 * for other schemas. Every other permission's schema is an unanchored regex
 * against the row's checked name; a field-restricted one only reaches rows
 * that share a field, and `all` covers every action. The administrator row
 * itself is held directly or not at all, and every other filtered permission
 * is conditional and never covers. The identity row follows the core's
 * identity check instead of the pattern rule: only an entry on exactly
 * `System__identity` with `manage` or `all` covers it, whatever its fields or
 * filter, and a broader schema such as `System` never does.
 */
function covers(permission: IRolePermission, row: IMatrixRow, action: string): boolean {
    if (isAdministratorEntry(permission)) return isAdministratorGrant(permission);
    if (row.schema === IDENTITY_PERMISSION_SCHEMA) return isIdentityEntry(permission);
    if (permission.filter) return false;
    if (isAdministratorEntry(row)) return false;
    const actionMatches = permission.actions.includes("all") || permission.actions.includes(action);
    if (permission.schema === "Special") {
        return specialFlagSchema(permission.fields) === checkedName(row) && actionMatches;
    }
    let matches = false;
    try {
        matches = new RegExp(permission.schema).test(checkedName(row));
    } catch {
        return false;
    }
    if (!matches) return false;
    const fields = permission.fields ?? [];
    // A `Special` row's fields are part of its flag name, not field paths.
    const rowFields = row.schema === "Special" ? [] : row.fields;
    if (fields.length > 0 && !fields.some((field) => rowFields.includes(field))) return false;
    return actionMatches;
}

/** State of every column for a row (or one of its filter lines), with the permissions that produce it. */
export function rowStates(
    permissions: Array<IRolePermission>,
    row: IMatrixRow,
    columns: Array<string>,
    filter: string = "",
): Record<string, { state: CellState; sources: Array<ICellSource> }> {
    const direct = permissions.filter((permission) => isDirectFor(permission, row, filter));
    const broader = permissions.filter((permission) => !isDirectFor(permission, row, filter));
    const sourcesOf = (type: GrantType, action: string): Array<ICellSource> => broader
        .filter((permission) => permission.type === type && covers(permission, row, action))
        .map((permission) => ({ schema: permission.schema, actions: permission.actions }));

    const result: Record<string, { state: CellState; sources: Array<ICellSource> }> = {};
    for (const action of columns) {
        if (!row.actions.includes(action)) {
            result[action] = { state: "none", sources: [] };
            continue;
        }
        if (direct.some((permission) => permission.type === "disallow" && permission.actions.includes(action))) {
            result[action] = { state: "denied", sources: [] };
            continue;
        }
        const deniedBy = sourcesOf("disallow", action);
        if (deniedBy.length > 0) {
            result[action] = { state: "inheritedDenied", sources: deniedBy };
            continue;
        }
        if (direct.some((permission) => permission.type === "allow" && permission.actions.includes(action))) {
            result[action] = { state: "direct", sources: [] };
            continue;
        }
        const grantedBy = sourcesOf("allow", action);
        result[action] = { state: grantedBy.length > 0 ? "inherited" : "none", sources: grantedBy };
    }
    return result;
}

/**
 * `rowStates` memoised per permission list: the widget asks for the same
 * lines over and over (rendering, sorting, the granted filter, column faces),
 * and every answer runs a regex per role permission. A toggle produces a new
 * list, so the cache turns over with it.
 */
const statesCache = new WeakMap<Array<IRolePermission>, Map<string, ReturnType<typeof rowStates>>>();

export function rowStatesCached(
    permissions: Array<IRolePermission>,
    row: IMatrixRow,
    columns: Array<string>,
    filter: string = "",
): ReturnType<typeof rowStates> {
    let byLine = statesCache.get(permissions);
    if (!byLine) {
        byLine = new Map();
        statesCache.set(permissions, byLine);
    }
    // The columns are part of the key: the same line asked before the catalogue
    // loaded (no columns) must not answer for the loaded matrix.
    const key = `${row.key}|${filter}|${columns.join(",")}`;
    let states = byLine.get(key);
    if (!states) {
        states = rowStates(permissions, row, columns, filter);
        byLine.set(key, states);
    }
    return states;
}

/** The actions a line holds directly with the given type (union over its direct permissions). */
export function directActions(
    permissions: Array<IRolePermission>,
    row: IMatrixRow,
    type: GrantType = "allow",
    filter: string = "",
): Array<string> {
    const actions = new Set<string>();
    permissions
        .filter((permission) => permission.type === type && isDirectFor(permission, row, filter))
        .forEach((permission) => permission.actions.forEach((action) => actions.add(action)));
    return sortActions(actions);
}

/**
 * The permission list after setting exactly `actions` of `type` on a line. An
 * existing direct permission of that type is rewritten in place (keeping its
 * hid and label); none left means the permission is dropped; a new one is
 * appended with the registered label (and the line's filter). The same
 * actions are taken away from the line's direct permission of the opposite
 * type, so an allow and a deny never name the same action. Permissions that
 * do not name the line stay untouched.
 */
export function setRowActions(
    permissions: Array<IRolePermission>,
    row: IMatrixRow,
    actions: Array<string>,
    type: GrantType = "allow",
    filter: string = "",
): Array<IRolePermission> {
    const wanted = sortActions(new Set(actions.filter((action) => row.actions.includes(action))));
    let written = false;
    const next: Array<IRolePermission> = [];
    for (const permission of permissions) {
        if (!isDirectFor(permission, row, filter)) {
            next.push(permission);
            continue;
        }
        if (permission.type !== type) {
            const remaining = permission.actions.filter((action) => !wanted.includes(action));
            if (remaining.length > 0) next.push(remaining.length === permission.actions.length ? permission : { ...permission, actions: remaining });
            continue;
        }
        // Several direct permissions of one type collapse into the first one.
        if (written || wanted.length === 0) continue;
        next.push({ ...permission, actions: wanted });
        written = true;
    }
    if (!written && wanted.length > 0) {
        const created: IRolePermission = { label: row.label, type, schema: row.schema, actions: wanted };
        if (row.fields.length > 0) created.fields = [...row.fields];
        if (filter) created.filter = filter;
        next.push(created);
    }
    return next;
}

export function toggleAction(
    permissions: Array<IRolePermission>,
    row: IMatrixRow,
    action: string,
    type: GrantType = "allow",
    filter: string = "",
): Array<IRolePermission> {
    const current = directActions(permissions, row, type, filter);
    const next = current.includes(action)
        ? current.filter((value) => value !== action)
        : [...current, action];
    return setRowActions(permissions, row, next, type, filter);
}

/** What a line holds directly on an action: the click cycle's position. */
export type DirectState = "allow" | "disallow" | "none";

export function directState(permissions: Array<IRolePermission>, row: IMatrixRow, action: string, filter: string = ""): DirectState {
    if (directActions(permissions, row, "disallow", filter).includes(action)) return "disallow";
    if (directActions(permissions, row, "allow", filter).includes(action)) return "allow";
    return "none";
}

/**
 * The click cycle over a set of cells: all allowed → deny them all, all denied
 * → clear them all, anything else (empty or mixed) → allow them all.
 */
export function cycleTarget(states: Array<DirectState>): DirectState {
    if (states.length > 0 && states.every((state) => state === "allow")) return "disallow";
    if (states.length > 0 && states.every((state) => state === "disallow")) return "none";
    return "allow";
}

/** Sets `actions` of a line to `target`; `none` clears both an allow and a deny. */
export function applyTarget(
    permissions: Array<IRolePermission>,
    row: IMatrixRow,
    actions: Array<string>,
    target: DirectState,
    filter: string = "",
): Array<IRolePermission> {
    if (target === "none") {
        const allow = directActions(permissions, row, "allow", filter).filter((action) => !actions.includes(action));
        const deny = directActions(permissions, row, "disallow", filter).filter((action) => !actions.includes(action));
        return setRowActions(setRowActions(permissions, row, allow, "allow", filter), row, deny, "disallow", filter);
    }
    const current = directActions(permissions, row, target, filter);
    return setRowActions(permissions, row, [...current, ...actions], target, filter);
}

/** One click on a cell: none → allow → deny → none. */
export function cycleAction(permissions: Array<IRolePermission>, row: IMatrixRow, action: string, filter: string = ""): Array<IRolePermission> {
    return applyTarget(permissions, row, [action], cycleTarget([directState(permissions, row, action, filter)]), filter);
}

/** One click on a line's own checkbox: cycles all its registered actions together. */
export function cycleRow(permissions: Array<IRolePermission>, row: IMatrixRow, filter: string = ""): Array<IRolePermission> {
    const states = row.actions.map((action) => directState(permissions, row, action, filter));
    return applyTarget(permissions, row, row.actions, cycleTarget(states), filter);
}

/** The filters the role holds on a row, one line each, in order of appearance. */
export function rowFilters(permissions: Array<IRolePermission>, row: IMatrixRow): Array<string> {
    const filters: Array<string> = [];
    for (const permission of permissions) {
        if (!namesRow(permission, row) || !permission.filter) continue;
        if (!filters.includes(permission.filter)) filters.push(permission.filter);
    }
    return filters;
}

/** Moves a row's filter line to another filter (all its permissions follow). */
export function setRowFilter(permissions: Array<IRolePermission>, row: IMatrixRow, oldFilter: string, newFilter: string): Array<IRolePermission> {
    if (!newFilter || oldFilter === newFilter) return permissions;
    return permissions.map((permission) => isDirectFor(permission, row, oldFilter) ? { ...permission, filter: newFilter } : permission);
}

/** Drops a row's filter line with every permission on it. */
export function removeRowFilter(permissions: Array<IRolePermission>, row: IMatrixRow, filter: string): Array<IRolePermission> {
    return permissions.filter((permission) => !isDirectFor(permission, row, filter));
}

/**
 * Filters run as a query against the record, so only a content entity row
 * can carry one (PermissionChecker also ignores filters on field grants).
 */
export function canFilter(row: IMatrixRow): boolean {
    return row.segments[0] === "Content" && row.segments.length === 3 && row.fields.length === 0;
}

/**
 * The leaf conditions of a permission filter (the `fields` object of an
 * IFilter as JSON) as `path operator value` labels, walking `$and` / `$or`
 * branches. An unparsable filter yields its raw text.
 */
export function filterConditions(filter: string): Array<string> {
    let fields: unknown;
    try {
        fields = JSON.parse(filter);
    } catch {
        return [filter];
    }
    const labels: Array<string> = [];
    const walk = (node: unknown) => {
        if (!node || typeof node !== "object" || Array.isArray(node)) return;
        for (const [path, condition] of Object.entries(node as Record<string, unknown>)) {
            if (path === "$and" || path === "$or") {
                (Array.isArray(condition) ? condition : []).forEach(walk);
                continue;
            }
            if (!condition || typeof condition !== "object" || Array.isArray(condition)) {
                labels.push(`${path} = ${String(condition)}`);
                continue;
            }
            for (const [operator, operatorValue] of Object.entries(condition as Record<string, unknown>)) {
                const shown = Array.isArray(operatorValue) ? operatorValue.join(", ") : String(operatorValue ?? "");
                labels.push(`${path} ${operator} ${shown}`);
            }
        }
    };
    walk(fields);
    return labels;
}

/** Role permissions no registered row names: regex schemas and unknown schemas. */
export function unmatchedPermissions(permissions: Array<IRolePermission>, matrix: IPermissionMatrix): Array<IRolePermission> {
    const rows = allRows(matrix);
    return permissions.filter((permission) => !rows.some((row) => namesRow(permission, row)));
}

/**
 * Rows for the permissions no registration names, so a wildcard or a stale
 * schema is edited in the matrix like any other line. Every column is usable
 * on them: nothing says which actions such a schema knows.
 */
export function unregisteredRows(permissions: Array<IRolePermission>, matrix: IPermissionMatrix): Array<IMatrixRow> {
    const rows = new Map<string, IMatrixRow>();
    for (const permission of unmatchedPermissions(permissions, matrix)) {
        const fields = permission.fields ?? [];
        const key = rowKey(permission.schema, fields);
        if (rows.has(key)) continue;
        rows.set(key, {
            key,
            schema: permission.schema,
            segments: permission.schema.split("__"),
            fields,
            label: permission.label,
            actions: matrix.columns,
            fieldRows: [],
            covering: false,
            unregistered: true,
        });
    }
    return Array.from(rows.values());
}

export function allRows(matrix: IPermissionMatrix): Array<IMatrixRow> {
    return matrix.groups.flatMap((group) => group.rows.flatMap((row) => [row, ...row.fieldRows]));
}

export interface IRowFilter {
    search?: string;
    group?: string;
    /** Keep only rows the role holds — directly or inherited — on at least one action. */
    onlyGranted?: boolean;
}

export type RowSort = "schema" | "granted";

function rowText(row: IMatrixRow, translate: (text: string) => string): string {
    return [
        ...row.segments.map(translate),
        ...row.fields,
        translate(row.label),
    ].join(" ").toLowerCase();
}

/**
 * Search texts memoised per matrix and translator: thousands of field rows
 * would otherwise be translated again on every keystroke.
 */
const textCache = new WeakMap<IPermissionMatrix, { translate: (text: string) => string; texts: Map<string, string> }>();

function rowTextCached(matrix: IPermissionMatrix, row: IMatrixRow, translate: (text: string) => string): string {
    let entry = textCache.get(matrix);
    if (!entry || entry.translate !== translate) {
        entry = { translate, texts: new Map() };
        textCache.set(matrix, entry);
    }
    let text = entry.texts.get(row.key);
    if (text === undefined) {
        text = rowText(row, translate);
        entry.texts.set(row.key, text);
    }
    return text;
}

export interface IVisibleRow {
    row: IMatrixRow;
    /** Field rows that survive the search (all of them without a search). */
    fieldRows: Array<IMatrixRow>;
    /** The search hit a field row, so the widget opens the row. */
    expandForSearch: boolean;
}

export interface IVisibleGroup {
    key: string;
    rows: Array<IVisibleRow>;
}

/**
 * Applies search, group and granted filters and sorts rows. Search matches
 * schema segments, field chains and the (translated) label; a match on a
 * field row keeps its parent visible and flags it for expansion. The role's
 * unregistered permissions join the group of their first segment as rows of
 * their own (a group of their own when no registration shares it).
 */
export function visibleGroups(
    matrix: IPermissionMatrix,
    permissions: Array<IRolePermission>,
    filter: IRowFilter,
    sort: RowSort,
    translate: (text: string) => string,
): Array<IVisibleGroup> {
    const terms = (filter.search ?? "").toLowerCase().split(/\s+/).filter((term) => term.length > 0);
    const matchesSearch = (row: IMatrixRow) => {
        if (terms.length === 0) return true;
        const text = rowTextCached(matrix, row, translate);
        return terms.every((term) => text.includes(term));
    };
    const grantedCount = (row: IMatrixRow) => {
        const states = rowStatesCached(permissions, row, matrix.columns);
        return Object.values(states).filter((cell) => cell.state !== "none").length + rowFilters(permissions, row).length;
    };

    const extra = unregisteredRows(permissions, matrix);
    const groups = matrix.groups.map((group) => ({ key: group.key, rows: [...group.rows] }));
    for (const row of extra) {
        const groupKey = row.segments[0];
        let group = groups.find((candidate) => candidate.key === groupKey);
        if (!group) {
            group = { key: groupKey, rows: [] };
            groups.push(group);
        }
        group.rows.push(row);
        // Code-point order, so `Content__his.*` sits right behind `Content__his`.
        group.rows.sort((a, b) => (a.schema < b.schema ? -1 : a.schema > b.schema ? 1 : 0)
            || (a.fields.join(".") < b.fields.join(".") ? -1 : a.fields.join(".") > b.fields.join(".") ? 1 : 0));
    }
    groups.sort((a, b) => a.key.localeCompare(b.key));

    const result: Array<IVisibleGroup> = [];
    for (const group of groups) {
        if (filter.group && group.key !== filter.group) continue;
        const rows: Array<IVisibleRow> = [];
        for (const row of group.rows) {
            const parentHit = matchesSearch(row);
            const fieldRows = parentHit ? row.fieldRows : row.fieldRows.filter(matchesSearch);
            if (!parentHit && fieldRows.length === 0) continue;
            if (filter.onlyGranted) {
                const keptFieldRows = fieldRows.filter((fieldRow) => grantedCount(fieldRow) > 0);
                if (grantedCount(row) === 0 && keptFieldRows.length === 0) continue;
                rows.push({ row, fieldRows: keptFieldRows, expandForSearch: !parentHit || keptFieldRows.length > 0 });
                continue;
            }
            rows.push({ row, fieldRows, expandForSearch: !parentHit });
        }
        if (rows.length === 0) continue;
        if (sort === "granted") {
            rows.sort((a, b) => grantedCount(b.row) - grantedCount(a.row) || a.row.schema.localeCompare(b.row.schema));
        }
        result.push({ key: group.key, rows });
    }
    return result;
}
