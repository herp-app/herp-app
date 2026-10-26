import type { IPermission } from "herp-types";
import type { OwnAction } from "herp-types/utils";
import {
    IDENTITY_PERMISSION_SCHEMA,
    OWN_ACTIONS,
    grantSchemaCovers,
    isAdministratorEntry,
    isAdministratorGrant,
    isIdentityEntry,
    isOwnAction,
    ownActionOf,
    specialFlagSchema,
} from "herp-types/utils";

/**
 * @file Pure model of the role editor's permission matrix: rows from the registered permission
 * catalogue, the state of each cell for a role's permission list as the core's PermissionChecker
 * reads it (a grant covers its schema and the schemas below it by whole `__` segment), and the
 * next permission list on a toggle.
 */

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
 * PermissionChecker matches a role's schema against the needed one by whole
 * `__` segments (`grantSchemaCovers`), so every level of a registered chain
 * is grantable whether or not a resolver
 * registered it: `Content__his__order` implies the rows `Content` and
 * `Content__his`. Missing levels are derived, with the union of the actions
 * below them. A `Special` flag and identity management (`System__identity`)
 * have no levels above them: the core honours them only by their own name.
 *
 * The own actions (`readOwn`, `updateOwn`, `deleteOwn`) narrow their base
 * action to the records the user owns. The core judges them by a content
 * record's owner and expands them on allow entries only, so they are columns
 * of Content rows alone and are granted, never denied: a grant of the base
 * action or `all` covers them, a deny of the base action or `all` denies
 * them, and an own grant never covers its base action. Which of these decides
 * an own cell follows the order the core reads the entries in (see
 * `coreOrder`), and a base cell an own grant narrows says so (`narrowedBy`).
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

/** A cell of a line: its state and the permissions that produce it. */
export interface IMatrixCell {
    state: CellState;
    sources: Array<ICellSource>;
    /**
     * The own grant that limits a granted base action to the user's own
     * records, as the core reads it after the grant (see `coreOrder`): the
     * `Content: all` of the installation's User role next to its own grant
     * `Update own` on Users grants update on the user's own record only.
     */
    narrowedBy?: Array<ICellSource>;
}

/** Well-known actions first, each own action right behind the action it narrows, everything else alphabetically behind them. */
const ACTION_ORDER: Array<string> = ["all", "create", "read", "update", "delete"].flatMap((action) => {
    const own = ownActionOf(action);
    return own ? [action, own] : [action];
});

/** How the matrix names the own actions; keyed by OwnAction, so a new one cannot go unlabelled. */
const OWN_ACTION_LABELS: Record<OwnAction, string> = {
    readOwn: "Read own",
    updateOwn: "Update own",
    deleteOwn: "Delete own",
};

/**
 * The translation key of an action's column: an own action by its label,
 * every other action by its name (the keys the translations already carry).
 */
export function actionLabel(action: string): string {
    return isOwnAction(action) ? OWN_ACTION_LABELS[action] : action;
}

/**
 * Whether a row offers the own actions. The core finds a record's owner on
 * content only, so a Content schema level carries them; a field row, a
 * `Special` flag or a schema of another group never does.
 */
export function offersOwnActions(row: Pick<IMatrixRow, "segments" | "fields">): boolean {
    return row.segments[0] === "Content" && row.fields.length === 0;
}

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
        const fields = permission.fields ?? [];
        const segments = permission.schema.split("__");
        // An own action registered where the core cannot judge it would offer a grant that confers nothing.
        const actions = permission.actions.filter((action) => !isOwnAction(action) || offersOwnActions({ segments, fields }));
        actions.forEach((action) => columns.add(action));
        const key = rowKey(permission.schema, fields);
        const existing = rows.get(key);
        if (existing) {
            // The same pair registered twice (per action, or by two resolvers) merges its
            // actions; the label of one registration would misname the merged line.
            existing.actions = sortActions(new Set([...existing.actions, ...actions]));
            if (existing.label !== permission.label) existing.label = `Permissions for ${permission.schema}`;
            continue;
        }
        rows.set(key, {
            key,
            schema: permission.schema,
            segments,
            fields,
            label: permission.label,
            actions: sortActions(actions),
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
 * for other schemas. Every other permission's schema covers the row's checked
 * name and the names below it by whole `__` segment, a regex anchored alike
 * (`grantSchemaCovers`); a field-restricted one only reaches rows
 * that share a field, and `all` covers every action. The administrator row
 * itself is held directly or not at all, and every other filtered permission
 * is conditional and never covers. The identity row follows the core's
 * identity check instead of the pattern rule: only an entry on exactly
 * `System__identity` with `manage` or `all` covers it, whatever its fields or
 * filter, and a broader schema such as `System` never does. `actions` are the
 * ones that count for the cell: any of them, or `all`, is enough.
 */
function covers(permission: IRolePermission, row: IMatrixRow, actions: Array<string>): boolean {
    if (isAdministratorEntry(permission)) return isAdministratorGrant(permission);
    if (row.schema === IDENTITY_PERMISSION_SCHEMA) return isIdentityEntry(permission);
    if (permission.filter) return false;
    if (isAdministratorEntry(row)) return false;
    const actionMatches = permission.actions.includes("all") || actions.some((action) => permission.actions.includes(action));
    if (permission.schema === "Special") {
        return specialFlagSchema(permission.fields) === checkedName(row) && actionMatches;
    }
    let matches = false;
    try {
        matches = grantSchemaCovers(permission.schema, checkedName(row));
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

function sourceOf(permission: IRolePermission): ICellSource {
    return { schema: permission.schema, actions: permission.actions };
}

/**
 * An own grant of `base` as the core reads it: an allow holding the own
 * action of `base` but neither `base` nor `all`, which grants its base action
 * on the user's own records only.
 */
function isOwnGrantOf(permission: IRolePermission, base: string): boolean {
    const own = ownActionOf(base);
    return own !== undefined && permission.type === "allow" && permission.actions.includes(own)
        && !permission.actions.includes(base) && !permission.actions.includes("all");
}

/**
 * The entries that decide a check of the `base` action on a line, in the
 * order PermissionChecker reads them; the last one decides. Taken are the
 * line's own entries and the broader ones covering it that grant `base`,
 * `all` or the own action of `base`, or deny `base` or `all` (a deny naming an
 * own action denies nothing). The core reads every entry holding `all` first,
 * the broadest first, then every other entry from the narrowest schema to the
 * broadest, the entries of one schema in list order. An own grant on a
 * broader schema gives way to a grant of `base` on a narrower one, as in the
 * core. Field-restricted entries are left out.
 */
function coreOrder(permissions: Array<IRolePermission>, row: IMatrixRow, base: string, filter: string): Array<IRolePermission> {
    const own = ownActionOf(base);
    const relevant = permissions.filter((permission) => {
        const actions = permission.type === "allow" && own ? [base, own] : [base];
        if (isDirectFor(permission, row, filter)) {
            return permission.actions.includes("all") || actions.some((action) => permission.actions.includes(action));
        }
        return covers(permission, row, actions);
    });
    const kept = relevant.filter((permission) => !isOwnGrantOf(permission, base) || !relevant.some((other) =>
        other.type === "allow" && !isOwnGrantOf(other, base) && !other.fields?.length && other.schema.length > permission.schema.length
    ));
    const position = new Map(permissions.map((permission, index) => [permission, index]));
    const at = (permission: IRolePermission) => position.get(permission) ?? 0;
    const holdsAll = (permission: IRolePermission) => permission.actions.includes("all");
    return [
        ...kept.filter(holdsAll).sort((a, b) => a.schema.length - b.schema.length || at(b) - at(a)),
        ...kept.filter((permission) => !holdsAll(permission)).sort((a, b) => b.schema.length - a.schema.length || at(a) - at(b)),
    ];
}

/**
 * The cell of an own action, decided like the core decides it (see
 * `coreOrder`): by the last entry it reads, unless an administrator grant
 * holds, which grants everything. The line's own grant shows as direct while
 * a grant decides; a deny of the base action or `all` read after it denies
 * the cell, one read before it does not (an entry holding `all` is read
 * before every other entry).
 */
function ownCell(permissions: Array<IRolePermission>, row: IMatrixRow, action: OwnAction, filter: string): IMatrixCell {
    const heldDirectly = permissions.some((permission) =>
        permission.type === "allow" && isDirectFor(permission, row, filter) && permission.actions.includes(action));
    const administrator = permissions.find((permission) => isAdministratorGrant(permission));
    const order = coreOrder(permissions, row, OWN_ACTIONS[action], filter);
    const decider = administrator ?? order[order.length - 1];
    if (!decider) {
        return { state: "none", sources: [] };
    }
    if (decider.type === "disallow") {
        return { state: "inheritedDenied", sources: [sourceOf(decider)] };
    }
    return heldDirectly ? { state: "direct", sources: [] } : { state: "inherited", sources: [sourceOf(decider)] };
}

/** State of every column for a row (or one of its filter lines), with the permissions that produce it. */
export function rowStates(
    permissions: Array<IRolePermission>,
    row: IMatrixRow,
    columns: Array<string>,
    filter: string = "",
): Record<string, IMatrixCell> {
    const direct = permissions.filter((permission) => isDirectFor(permission, row, filter));
    const broader = permissions.filter((permission) => !isDirectFor(permission, row, filter));
    const sourcesOf = (type: GrantType, actions: Array<string>): Array<ICellSource> => broader
        .filter((permission) => permission.type === type && covers(permission, row, actions))
        .map(sourceOf);
    // An own grant read after a grant of its base action narrows that grant to the user's own
    // records (see IMatrixCell.narrowedBy); the administrator grant is never narrowed.
    const narrowing = (action: string): Array<ICellSource> | undefined => {
        const own = ownActionOf(action);
        if (!own || !row.actions.includes(own) || permissions.some((permission) => isAdministratorGrant(permission))) {
            return undefined;
        }
        const order = coreOrder(permissions, row, action, filter);
        const decider = order[order.length - 1];
        return decider && isOwnGrantOf(decider, action) ? [sourceOf(decider)] : undefined;
    };

    const result: Record<string, IMatrixCell> = {};
    for (const action of columns) {
        if (!row.actions.includes(action)) {
            result[action] = { state: "none", sources: [] };
            continue;
        }
        if (isOwnAction(action)) {
            result[action] = ownCell(permissions, row, action, filter);
            continue;
        }
        if (direct.some((permission) => permission.type === "disallow" && permission.actions.includes(action))) {
            result[action] = { state: "denied", sources: [] };
            continue;
        }
        const deniedBy = sourcesOf("disallow", [action]);
        if (deniedBy.length > 0) {
            result[action] = { state: "inheritedDenied", sources: deniedBy };
            continue;
        }
        const narrowedBy = narrowing(action);
        if (direct.some((permission) => permission.type === "allow" && permission.actions.includes(action))) {
            result[action] = { state: "direct", sources: [], ...(narrowedBy ? { narrowedBy } : {}) };
            continue;
        }
        const grantedBy = sourcesOf("allow", [action]);
        result[action] = grantedBy.length > 0
            ? { state: "inherited", sources: grantedBy, ...(narrowedBy ? { narrowedBy } : {}) }
            : { state: "none", sources: [] };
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

/** The direct part of a cell state, for the line and column summaries. */
export function directOf(state: CellState): DirectState {
    if (state === "direct") return "allow";
    if (state === "denied") return "disallow";
    return "none";
}

/**
 * The click cycle over a set of cells: all allowed → deny them all, all denied
 * → clear them all, anything else (empty or mixed) → allow them all. Cells of
 * an own action are allow-only: all allowed → clear them all, anything else →
 * allow them all. A deny stored on one counts as nothing there, as in the core.
 */
export function cycleTarget(states: Array<DirectState>, allowOnly: boolean = false): DirectState {
    const allAllowed = states.length > 0 && states.every((state) => state === "allow");
    if (allowOnly) return allAllowed ? "none" : "allow";
    if (allAllowed) return "disallow";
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

/** One click on a cell: none → allow → deny → none, and none → allow → none for an own action. */
export function cycleAction(permissions: Array<IRolePermission>, row: IMatrixRow, action: string, filter: string = ""): Array<IRolePermission> {
    return applyTarget(permissions, row, [action], cycleTarget([directState(permissions, row, action, filter)], isOwnAction(action)), filter);
}

/**
 * The actions the line checkbox cycles: every registered action but the own
 * ones. The base actions already cover those, and a deny of the line must not
 * write denies the core ignores.
 */
export function rowCycleActions(row: IMatrixRow): Array<string> {
    return row.actions.filter((action) => !isOwnAction(action));
}

/**
 * The cells the line checkbox summarises: the ones it cycles, plus an own
 * action the line grants directly. An own action that is only covered would
 * make a fully granted line look partial.
 */
export function rowSummaryActions(row: IMatrixRow, states: ReturnType<typeof rowStates>): Array<string> {
    return row.actions.filter((action) => !isOwnAction(action) || states[action]?.state === "direct");
}

/**
 * One click on a line's own checkbox: cycles all its registered actions
 * together (see rowCycleActions). A denied line holds nothing else: its own
 * grants go with the deny, as the core would read them after its `all` and
 * grant the user's own records still.
 */
export function cycleRow(permissions: Array<IRolePermission>, row: IMatrixRow, filter: string = ""): Array<IRolePermission> {
    const actions = rowCycleActions(row);
    const states = actions.map((action) => directState(permissions, row, action, filter));
    const target = cycleTarget(states);
    const next = applyTarget(permissions, row, actions, target, filter);
    return target === "disallow" ? applyTarget(next, row, row.actions.filter(isOwnAction), "none", filter) : next;
}

/**
 * One click on a column's checkbox: cycles the action on the unfiltered line
 * of every given row that registered it, judged by what the rows hold
 * directly. An own action cycles allow-only, like its cells.
 */
export function cycleColumn(
    permissions: Array<IRolePermission>,
    rows: Array<IMatrixRow>,
    action: string,
    columns: Array<string>,
): Array<IRolePermission> {
    const supporting = rows.filter((row) => row.actions.includes(action));
    const target = cycleTarget(
        supporting.map((row) => directOf(rowStatesCached(permissions, row, columns)[action].state)),
        isOwnAction(action),
    );
    let next = permissions;
    for (const row of supporting) next = applyTarget(next, row, [action], target);
    return next;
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
 * on them, the own actions on a Content level only: nothing says which
 * actions such a schema knows. An own action the role already holds on such a
 * row (a wildcard like `.*` reaches content too) stays offered, so editing
 * another action of the line keeps it.
 */
export function unregisteredRows(permissions: Array<IRolePermission>, matrix: IPermissionMatrix): Array<IMatrixRow> {
    const rows = new Map<string, IMatrixRow>();
    for (const permission of unmatchedPermissions(permissions, matrix)) {
        const fields = permission.fields ?? [];
        const key = rowKey(permission.schema, fields);
        if (rows.has(key)) continue;
        const segments = permission.schema.split("__");
        const heldOwn = permissions
            .filter((held) => held.schema === permission.schema && sameFields(held.fields, fields))
            .flatMap((held) => held.actions.filter(isOwnAction));
        rows.set(key, {
            key,
            schema: permission.schema,
            segments,
            fields,
            label: permission.label,
            actions: matrix.columns.filter((action) => !isOwnAction(action) || offersOwnActions({ segments, fields }) || heldOwn.includes(action)),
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
