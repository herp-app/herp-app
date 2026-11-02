import type { ISchema, IValues, PresentationMode } from 'herp-types';
import type { DeviceKind } from '../../app/AppContext';

/**
 * @file Synthetic "context fields" for visibility conditions.
 *
 * The normal filter schema only exposes the target entity's own fields. These
 * pseudo-fields let a condition match against *app context* values instead —
 * the current user, their roles, the current time, the host's presentation, the
 * device and the page-area placement — e.g.
 *   - `ctx_currentRoles $in [Admin]`  → only visible for admins
 *   - `ctx_currentHour $gte 12`        → only visible in the afternoon
 *   - `ctx_currentUser $eq <user>`     → only visible for a specific user
 *   - `ctx_presentation $eq read`      → only visible where the record is read
 *                                        (a display), not edited or created
 *   - `ctx_device $ne mobile`          → hidden in the phone app (the
 *                                        `/mobile.html` entry; the web app in a
 *                                        phone browser counts as `desktop`)
 *   - `ctx_pageArea $ne inline`        → inside a page area: hidden where it
 *                                        renders inline (phone, modal, embedded)
 *                                        instead of at its page position; unset
 *                                        outside page areas
 *
 * They are defined entirely client-side (the values are global, not
 * entity-derived) and merged into the loaded filter schema by FieldFilterChips
 * when a field opts in via `contextFields`. The matching `ctx_*` values are
 * injected into the evaluated record by {@link buildContextFilterValues} (see
 * `useLayoutVisibility`). Conditions are evaluated client-side via mingo, so
 * these only make sense for visibility — never for server-side view filters.
 *
 * Prefix rationale: `ctx_` has no leading `_` (filtered out by useFilterSchema)
 * and no leading `$` (a mingo logical operator). Field.tsx resolves the value
 * widget purely from `fieldType` + `reference.type`, so no widget hids or
 * backend `populateSchemaWidgets` pass is needed.
 */

const FILTER_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const USERS_TYPE = 'Content__system__users';
const ROLES_TYPE = 'Content__system__roles';

type AnyField = Record<string, unknown>;

const OP_LABEL: Record<string, string> = {
    $eq: 'equal',
    $ne: 'not equal',
    $in: 'one of',
    $gt: 'greater than',
    $gte: 'greater or equal',
    $lt: 'less than',
    $lte: 'less or equal',
    $exists: 'exists',
};

/** Value input for one operator — mirrors the backend `getFiltersForField` shape:
 *  `$in` wraps the base field in a `multiple`; `$exists` is a boolean; every
 *  other operator is a copy of the base field. */
function valueField(op: string, base: AnyField): AnyField {
    if (op === '$in') {
        return {
            _hid: `__ctxin_${String(base.name)}`,
            type: 'field',
            fieldType: 'multiple',
            name: 'in',
            label: OP_LABEL.$in,
            bundle: FILTER_BUNDLE,
            optional: true,
            items: { ...base },
        };
    }
    if (op === '$exists') {
        return {
            _hid: `__ctxexists_${String(base.name)}`,
            type: 'field',
            fieldType: 'boolean',
            name: 'exists',
            label: OP_LABEL.$exists,
            bundle: FILTER_BUNDLE,
            optional: true,
        };
    }
    return { ...base, name: op.slice(1), label: OP_LABEL[op] ?? op, optional: true };
}

/** A filterable field: a `block` whose `fields` map operator → value input. */
function block(name: string, label: string, base: AnyField, ops: string[]): AnyField {
    const fields: Record<string, AnyField> = {};
    for (const op of ops) fields[op] = valueField(op, base);
    return {
        _hid: `__ctxblock_${name}`,
        type: 'field',
        fieldType: 'block',
        name,
        label,
        bundle: FILTER_BUNDLE,
        optional: true,
        fields,
    };
}

const userBase: AnyField = {
    _hid: '__ctx_user', type: 'field', fieldType: 'reference', name: 'ctx_currentUser',
    label: 'Current user', bundle: FILTER_BUNDLE, optional: true, reference: { type: USERS_TYPE },
};
const roleBase: AnyField = {
    _hid: '__ctx_role', type: 'field', fieldType: 'reference', name: 'ctx_currentRoles',
    label: 'Current role', bundle: FILTER_BUNDLE, optional: true, reference: { type: ROLES_TYPE },
};
const hourBase: AnyField = {
    _hid: '__ctx_hour', type: 'field', fieldType: 'number', name: 'ctx_currentHour',
    label: 'Current hour (0–23)', bundle: FILTER_BUNDLE, optional: true,
};
const weekdayBase: AnyField = {
    _hid: '__ctx_weekday', type: 'field', fieldType: 'enumeration', name: 'ctx_currentWeekday',
    label: 'Current weekday', bundle: FILTER_BUNDLE, optional: true,
    items: { '1': 'Monday', '2': 'Tuesday', '3': 'Wednesday', '4': 'Thursday', '5': 'Friday', '6': 'Saturday', '0': 'Sunday' },
};
const nowBase: AnyField = {
    _hid: '__ctx_now', type: 'field', fieldType: 'date', name: 'ctx_now',
    label: 'Current date & time', bundle: FILTER_BUNDLE, optional: true,
};
const todayBase: AnyField = {
    _hid: '__ctx_today', type: 'field', fieldType: 'date', name: 'ctx_today',
    label: 'Today (date)', bundle: FILTER_BUNDLE, optional: true,
};

const presentationBase: AnyField = {
    _hid: '__ctx_presentation', type: 'field', fieldType: 'enumeration', name: 'ctx_presentation',
    label: 'Presentation', bundle: FILTER_BUNDLE, optional: true,
    items: { read: 'Read', edit: 'Edit', create: 'Create' },
};

const deviceBase: AnyField = {
    _hid: '__ctx_device', type: 'field', fieldType: 'enumeration', name: 'ctx_device',
    label: 'Device', bundle: FILTER_BUNDLE, optional: true,
    items: { mobile: 'Phone app', desktop: 'Desktop / browser' },
};

const pageAreaBase: AnyField = {
    _hid: '__ctx_pageArea', type: 'field', fieldType: 'enumeration', name: 'ctx_pageArea',
    label: 'Page area', bundle: FILTER_BUNDLE, optional: true,
    items: { placed: 'At its page position', inline: 'Inline (no page position)' },
};

/** Operators offered for a host-context field, by its fieldType. */
function opsForFieldType(fieldType: string | undefined): string[] {
    switch (fieldType) {
        case 'boolean': return ['$eq', '$ne', '$exists'];
        case 'number': return ['$eq', '$ne', '$gt', '$gte', '$lt', '$lte'];
        case 'date': return ['$gt', '$gte', '$lt', '$lte'];
        case 'reference':
        case 'enumeration':
        case 'string': return ['$eq', '$ne', '$in', '$exists'];
        default: return ['$eq', '$ne'];
    }
}

/** Wrap a host's `contextSchema` (its `hostContext` keys) as filterable blocks,
 *  so a visibility condition can gate directly on a declared key (e.g.
 *  `duplicate $eq true`). The field key is used verbatim — it matches the merged
 *  `hostContext` values in LayoutVisibility. */
export function getHostContextFilterFields(schema: ISchema | undefined): ISchema {
    const out: Record<string, AnyField> = {};
    for (const [name, field] of Object.entries(schema ?? {})) {
        const base: AnyField = { ...(field as AnyField), bundle: FILTER_BUNDLE };
        // " - " prefix → the field picker groups these under "Host context".
        out[name] = block(name, `Host context - ${(base.label as string) ?? name}`, base, opsForFieldType(base.fieldType as string));
    }
    return out as unknown as ISchema;
}

/** The pseudo-field block map to merge into `filterSchema.filters.items.fields`.
 *  Labels carry a "Context - " prefix so the field picker groups them under
 *  "Context" (the `groupBy` in FilterConditionRow splits the label on " - "). */
export function getContextFilterFields(): ISchema {
    return {
        ctx_currentUser: block('ctx_currentUser', 'Context - Current user', userBase, ['$eq', '$ne', '$in', '$exists']),
        ctx_currentRoles: block('ctx_currentRoles', 'Context - Current role', roleBase, ['$in']),
        ctx_currentHour: block('ctx_currentHour', 'Context - Current hour (0–23)', hourBase, ['$eq', '$ne', '$gt', '$gte', '$lt', '$lte']),
        ctx_currentWeekday: block('ctx_currentWeekday', 'Context - Current weekday', weekdayBase, ['$in']),
        ctx_now: block('ctx_now', 'Context - Current date & time', nowBase, ['$gt', '$gte', '$lt', '$lte']),
        ctx_today: block('ctx_today', 'Context - Today (date)', todayBase, ['$gt', '$gte', '$lt', '$lte']),
        ctx_presentation: block('ctx_presentation', 'Context - Presentation', presentationBase, ['$eq', '$ne', '$in']),
        ctx_device: block('ctx_device', 'Context - Device', deviceBase, ['$eq', '$ne']),
        ctx_pageArea: block('ctx_pageArea', 'Context - Page area', pageAreaBase, ['$eq', '$ne', '$exists']),
    } as unknown as ISchema;
}

/** Where a page area's region renders: `placed` = portalled to its page-host
 *  target (rail, header media, header meta), `inline` = where it sits in the
 *  layout (phone, record modal, embedded display, nested layout). */
export type PageAreaPlacement = 'placed' | 'inline';

/** Values for the pseudo-fields that come from the surrounding host rather than
 *  from the user or the clock. */
export interface ContextFilterExtras {
    /** How the enclosing host presents its record (the `presentation` data-context
     *  key): `read` in a display, `edit` / `create` in a form; unset when no host
     *  publishes one (e.g. a dashboard or a search form). */
    presentation?: PresentationMode;
    /** The device the page runs on (`deviceAtom`): `mobile` in the phone app,
     *  `desktop` everywhere else. */
    device?: DeviceKind;
    /** Placement of the enclosing page area; unset outside page areas. */
    pageArea?: PageAreaPlacement;
}

/** The runtime values for the pseudo-fields, merged into the record before mingo
 *  evaluation. Keys must match {@link getContextFilterFields}. */
export function buildContextFilterValues(user: { _hid?: unknown; roles?: unknown } | undefined, extra?: ContextFilterExtras): IValues {
    const now = new Date();
    return {
        ctx_currentUser: user?._hid ? String(user._hid) : undefined,
        ctx_currentRoles: Array.isArray(user?.roles) ? user?.roles : [],
        ctx_currentHour: now.getHours(),
        ctx_currentWeekday: String(now.getDay()),
        ctx_now: now.toISOString(),
        ctx_today: now.toISOString().slice(0, 10),
        ctx_presentation: extra?.presentation,
        ctx_device: extra?.device,
        ctx_pageArea: extra?.pageArea,
    } as unknown as IValues;
}

/** Whether a filter-schema field path is a context pseudo-field. */
export const isContextFilterField = (path: string): boolean => path.startsWith('ctx_');
