import type { IField, ISchema, IValues } from 'herp-types';
import { cloneDeep, get as getPath, set as setPath } from 'lodash';
import { getHid } from '../../../../utils/helper';

/** Field-definition keys the settings form may edit. Identity and wiring keys
 *  (`_hid`, `type`, `bundle`, `fieldType`, widgets, …) are managed by the
 *  widget itself, so they never reach the form. */
export const EDITABLE_SETTINGS = [
    'label', 'name', 'description', 'optional', 'defaultValue',
    'items', 'reference', 'assetType', 'options', 'format', 'vocabulary',
];

/** Container types the manager cannot author yet — the field type accepts them
 *  (they can be defined in configuration), but editing needs a nested editor,
 *  which is a follow-up. */
export const UNSUPPORTED_TYPES = ['multiple', 'document', 'block', 'dynamicDocumentSchema', 'dynamicDocumentValues', 'schema', 'keyValue', 'hid', 'unknown'];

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

/** Entry as the settings form sees it: only the editable settings. Identity
 *  and wiring keys stay out — the form echoes every seeded key back (`_hid`
 *  as an empty string), which would strip the entry's identity on commit. */
export function buildSeed(entry: IField): IValues {
    const seed: Record<string, unknown> = {};
    for (const key of EDITABLE_SETTINGS) {
        if (key in entry) seed[key] = (entry as Record<string, unknown>)[key];
    }
    return seed as IValues;
}

interface IBindSetting { from: string; into: string }

function applyBindings(definition: IField, entry: IField): IField | undefined {
    const clone = cloneDeep(definition) as IField & { bindSetting?: IBindSetting; fields?: Record<string, IField>; items?: IField };

    const bind = clone.bindSetting;
    if (bind) {
        delete clone.bindSetting;
        const source = getPath(entry, bind.from) as unknown;
        // No source value, nothing the editor could offer — the setting hides
        // until its dependency is set (e.g. allowed terms without a vocabulary).
        if (source === undefined || source === null || source === '') return undefined;
        setPath(clone as object, bind.into, source);
    }

    if (clone.fields) {
        const nextFields: Record<string, IField> = {};
        for (const [key, sub] of Object.entries(clone.fields)) {
            const bound = applyBindings(sub, entry);
            if (bound) nextFields[key] = bound;
        }
        clone.fields = nextFields;
    }
    if (clone.items) {
        const boundItems = applyBindings(clone.items, entry);
        if (!boundItems) return undefined;
        clone.items = boundItems;
    }

    return clone;
}

/**
 * Resolves settings whose DEFINITION depends on another setting's current
 * value: a definition carrying `bindSetting: { from, into }` (declared in the
 * field type's settings meta, e.g. the allowed-terms picker bound to the
 * entry's own vocabulary) gets the entry's `from` value copied to its `into`
 * path before rendering. Without a source value the setting is dropped.
 * Generic — the manager knows the mechanism, never the field type.
 */
export function bindDependentSettings(settingsSchema: ISchema, entry: IField): ISchema {
    const output: ISchema = {};
    for (const [key, definition] of Object.entries(settingsSchema)) {
        const bound = applyBindings(definition as IField, entry);
        if (bound) output[key] = bound as ISchema[string];
    }
    return output;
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
