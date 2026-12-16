import type { IField, IFieldWidget, ISchema } from 'herp-types';
import { entryOrder, nextEntryOrder } from 'herp-core';
import { getHid } from '../../../../utils/helper';
import { localFieldHid, localWidgetHid } from '../../../../utils/localFieldHid';

/**
 * @file The entry rows of the dynamic schema manager: which types it can author, sorting, pasting
 * and serializing entries.
 */

/** Container types the manager cannot author — the storage contract forbids
 *  them as entries anyway (`multiple` is the sanctioned exception and is
 *  authored through the designer-based entry editor). */
export const UNSUPPORTED_TYPES = ['document', 'block', 'dynamicDocumentSchema', 'dynamicDocumentValues', 'schema', 'keyValue', 'hid', 'unknown'];

/** Types that may not sit INSIDE an entry (list items, group members) —
 *  mirrors the API's `FORBIDDEN_GROUP_MEMBER_TYPES`. `document` is legal as
 *  a multiple's items only (that IS the repeatable group). */
export const FORBIDDEN_NESTED_TYPES = new Set(['block', 'document', 'multiple', 'dynamicDocumentSchema', 'dynamicDocumentValues']);

/** Envelope kind of a copied schema map — see utils/herpClipboard. */
export const SCHEMA_CLIPBOARD_KIND = 'dynamicDocumentSchema';

/**
 * One list row of the manager. The KEY is the row's identity: it is what ties
 * an inherited entry to the own entry refining it, so it stays stable when the
 * async parent schema arrives — an id derived from anything else (e.g. the
 * entry's hid) would flip at that moment and silently drop the selection.
 */
export interface IEntryRow {
    key: string;
    entry: IField;
    inherited: boolean;
    refined: boolean;
}

/**
 * Identity of one EDITING SESSION on a row — stable across a rename (the hid
 * never rotates), so the settings form is not remounted mid-keystroke while
 * the row key follows the typed name. Entries without a hid (possible for
 * configuration-authored default values) fall back to the key and accept a
 * remount on rename.
 */
export function entrySessionId(row: IEntryRow): string {
    return getHid(row.entry) || `key:${row.key}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A pasted entry with EVERY identity regenerated: entry, items, group members
 * and embedded widgets get fresh local hids — the copy came from another
 * record (possibly another installation), and sharing hids across records
 * would alias two unrelated definitions. Pure and non-mutating.
 */
export function regenerateEntryHids(entry: IField): IField {
    const out: Record<string, unknown> = { ...entry };
    out._hid = localFieldHid(String(out.fieldType ?? 'unknown'));

    for (const key of ['defaultInputWidget', 'defaultDisplayWidget'] as const) {
        const widget = out[key];
        if (isPlainObject(widget)) {
            out[key] = { ...widget, _hid: localWidgetHid() } as IFieldWidget;
        }
    }
    if (isPlainObject(out.items)) {
        out.items = regenerateEntryHids(out.items as IField);
    }
    if (isPlainObject(out.fields)) {
        const nextFields: Record<string, unknown> = {};
        for (const [key, member] of Object.entries(out.fields as Record<string, unknown>)) {
            nextFields[key] = isPlainObject(member) ? regenerateEntryHids(member as IField) : member;
        }
        out.fields = nextFields;
    }
    return out as unknown as IField;
}

/**
 * Filters a pasted payload down to the entries THIS manager may author:
 * a plain map of field definitions, gated by `allowedFieldTypes` and the
 * storage contract (no containers except a `multiple`, whose items/members
 * follow the nested rules). Anything else lands in `dropped` so the paste
 * can say what it skipped instead of failing at save time.
 */
export function sanitizePastedEntries(payload: unknown, allowedFieldTypes?: Array<string>): {
    accepted: Record<string, IField>;
    dropped: Array<string>;
} {
    const accepted: Record<string, IField> = {};
    const dropped: Array<string> = [];
    if (!isPlainObject(payload)) return { accepted, dropped };

    const allowed = allowedFieldTypes && allowedFieldTypes.length > 0 ? new Set(allowedFieldTypes) : undefined;
    const nestedAllowed = (fieldType: string): boolean =>
        !FORBIDDEN_NESTED_TYPES.has(fieldType) && (!allowed || allowed.has(fieldType));

    const entryAllowed = (entry: Record<string, unknown>): boolean => {
        const fieldType = String(entry.fieldType ?? '');
        if (!fieldType || UNSUPPORTED_TYPES.includes(fieldType)) return false;
        if (allowed && !allowed.has(fieldType)) return false;
        if (fieldType !== 'multiple') return true;

        const items = entry.items;
        if (!isPlainObject(items)) return false;
        const itemType = String(items.fieldType ?? '');
        if (itemType !== 'document') return nestedAllowed(itemType);
        const members = isPlainObject(items.fields) ? Object.values(items.fields as Record<string, unknown>) : [];
        return members.every(member => isPlainObject(member) && nestedAllowed(String(member.fieldType ?? '')));
    };

    for (const [key, entry] of Object.entries(payload)) {
        if (isPlainObject(entry) && entryAllowed(entry)) {
            accepted[key] = entry as unknown as IField;
        } else {
            dropped.push(key);
        }
    }
    return { accepted, dropped };
}

/**
 * The manager's own schema map after a drop: the own entries listed in
 * `orderedKeys` get `order` rewritten to their position 0..n-1 — a real value
 * change the collaboration patch can carry, unlike a key reorder. Entries
 * under inherited keys (refinements) are kept untouched: their position
 * belongs to the parent. Own entries missing from `orderedKeys` keep their
 * previous `order`. Pure and non-mutating.
 */
export function reorderOwnEntries(schema: ISchema, inheritedKeys: Set<string>, orderedKeys: Array<string>): ISchema {
    const next: ISchema = {};
    for (const [key, entry] of Object.entries(schema)) {
        if (inheritedKeys.has(key)) next[key] = entry;
    }
    orderedKeys.forEach((key, index) => {
        const entry = schema[key];
        if (entry && !inheritedKeys.has(key)) next[key] = { ...entry, order: index } as ISchema[string];
    });
    for (const [key, entry] of Object.entries(schema)) {
        if (!(key in next)) next[key] = entry;
    }
    return next;
}

/** The `order` an entry APPENDED to the own entries gets: one past the
 *  highest own order (refinements do not count — their order is the parent's). */
export function nextOwnEntryOrder(schema: ISchema, inheritedKeys: Set<string>): number {
    const own: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(schema)) {
        if (!inheritedKeys.has(key) && entryOrder(entry) !== undefined) own[key] = entry;
    }
    return nextEntryOrder(own);
}

/** Machine name derived from a label, used as the schema key of a new entry. */
export function toKey(label: string, taken: string[]): string {
    const base = label
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Za-z0-9]+(.)?/g, (_all, next: string | undefined) => (next ? next.toUpperCase() : ''))
        .replace(/^[0-9]+/, '');
    const candidate = base ? base[0].toLowerCase() + base.slice(1) : 'field';
    if (!taken.includes(candidate)) return candidate;
    let index = 2;
    while (taken.includes(`${candidate}${index}`)) index++;
    return `${candidate}${index}`;
}

/**
 * The hydrated designer field turned into what the record VALUE stores:
 * every in-flight designer tempHid (`__tmp_*`) rotated to a stable local
 * hid, widget `widgetType` collapsed to its hid string, cleared widget
 * slots (`undefined` from a designer delete) dropped, and cleared settings
 * (`null` — what input widgets emit on clear, e.g. an enumeration default
 * set to "None") dropped as well: record-embedded entries are validated by
 * the field type's own schema on the api, which knows no null, and the entry
 * map is stored with REPLACE semantics, so dropping the key IS the clear.
 * Pure and non-mutating.
 */
export function serializeEntry(field: IField, rotation: Map<string, string>): IField {
    const rotate = (tempHid: string, make: () => string): string => {
        const existing = rotation.get(tempHid);
        if (existing) return existing;
        const stable = make();
        rotation.set(tempHid, stable);
        return stable;
    };

    const serializeWidget = (widget: IFieldWidget, ownerHid: string): IFieldWidget => {
        const out: Record<string, unknown> = { ...widget };
        const widgetHid = String(out._hid ?? '');
        if (!widgetHid || widgetHid.startsWith('__tmp_')) {
            out._hid = widgetHid ? rotate(widgetHid, localWidgetHid) : localWidgetHid();
        }
        // The registry reference must be a hid string on the wire.
        if (out.widgetType && typeof out.widgetType === 'object') {
            out.widgetType = getHid(out.widgetType as Parameters<typeof getHid>[0]);
        }
        // A chooser stamps `forField` with the owning field's hid — which may
        // be a tempHid; the owner's rotated hid is the correct reference.
        if (typeof out.forField === 'string' && out.forField.startsWith('__tmp_')) {
            out.forField = ownerHid;
        }
        return out as unknown as IFieldWidget;
    };

    const walk = (node: IField): IField => {
        const out: Record<string, unknown> = { ...node };

        const ownHid = String(out._hid ?? '');
        if (ownHid.startsWith('__tmp_')) {
            out._hid = rotate(ownHid, () => localFieldHid(String(out.fieldType ?? 'unknown')));
        }
        const stableHid = String(out._hid ?? '');

        for (const key of ['defaultInputWidget', 'defaultDisplayWidget'] as const) {
            const value = out[key];
            if (value === undefined) {
                delete out[key]; // a designer delete leaves `undefined` behind
            } else if (value && typeof value === 'object') {
                out[key] = serializeWidget(value as IFieldWidget, stableHid);
            }
        }

        // Cleared settings: see the doc comment above.
        for (const [key, value] of Object.entries(out)) {
            if (value === null) delete out[key];
        }

        const items = out.items;
        if (items && typeof items === 'object') {
            out.items = walk(items as IField);
        }
        const fields = out.fields;
        if (fields && typeof fields === 'object') {
            const nextFields: Record<string, unknown> = {};
            for (const [key, member] of Object.entries(fields as Record<string, unknown>)) {
                nextFields[key] = member && typeof member === 'object' ? walk(member as IField) : member;
            }
            out.fields = nextFields;
        }

        return out as unknown as IField;
    };

    return walk(field);
}
