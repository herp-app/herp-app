import type { ConfigurationListKind } from '../configTypes/configurationListMerge.js';

/**
 * @file What a delivery has to know about single field types, said on the side of the fields: which
 * key of a field type is a list that merges additively (the items of an enumeration), and which key
 * a delivery writes only when it creates the field, because from then on it belongs to the instance
 * (the format of a serial). The field writers of the migrations, the app validation and the unit
 * model of a delivered package ask here.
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

/**
 * The list keys of every field type together, for a field whose type is not known (a dock into a
 * field of another app that names no field type). The first field type that names a key decides
 * its kind.
 */
export function fieldListsOfAnyType(): Readonly<Record<string, ConfigurationListKind>> {
    const lists: Record<string, ConfigurationListKind> = {};
    for (const typeLists of Object.values(FIELD_LISTS)) {
        for (const [key, kind] of Object.entries(typeLists)) {
            lists[key] ??= kind;
        }
    }
    return lists;
}

/** The keys of a field type a delivery writes only on a create; none for most types. */
export function fieldCreateOnlyKeysOf(fieldType: string): ReadonlyArray<string> {
    return Object.hasOwn(FIELD_CREATE_ONLY_KEYS, fieldType) ? FIELD_CREATE_ONLY_KEYS[fieldType] : [];
}
