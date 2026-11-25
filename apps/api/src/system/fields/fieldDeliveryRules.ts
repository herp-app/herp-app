import type { ConfigurationListKind } from '../configTypes/configurationListMerge.js';

/**
 * @file What a delivery has to know about single field types, said on the side of the fields: which
 * key of a field type is a list that merges additively (the items of an enumeration), and which key
 * a delivery writes only when it creates the field, because from then on it belongs to the instance
 * (the format of a serial). The field writers of the migrations and the app validation ask here.
 */

/** The list keys of a field type. */
const FIELD_LISTS: Readonly<Record<string, Readonly<Record<string, ConfigurationListKind>>>> = {
    enumeration: { items: 'keyedMap' },
};

/** The keys a delivery writes only on a create; an update keeps what the instance has. */
const FIELD_CREATE_ONLY_KEYS: Readonly<Record<string, ReadonlyArray<string>>> = {
    serial: ['format'],
};

/** The list keys of a field type; none for a type without a list. */
export function fieldListsOf(fieldType: string): Readonly<Record<string, ConfigurationListKind>> {
    return Object.hasOwn(FIELD_LISTS, fieldType) ? FIELD_LISTS[fieldType] : {};
}

/** The keys of a field type a delivery writes only on a create; none for most types. */
export function fieldCreateOnlyKeysOf(fieldType: string): ReadonlyArray<string> {
    return Object.hasOwn(FIELD_CREATE_ONLY_KEYS, fieldType) ? FIELD_CREATE_ONLY_KEYS[fieldType] : [];
}
