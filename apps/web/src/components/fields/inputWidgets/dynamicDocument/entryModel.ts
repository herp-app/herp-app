import type { IField, IValues } from 'herp-types';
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
