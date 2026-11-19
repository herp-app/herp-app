import type { IMigrationOperationParams } from 'herp-types';
import { isConfigurationListShaped, mergeConfigurationList, type DeliveryMode, type ConfigurationListKind } from '../../configTypes/configurationListMerge.js';

/**
 * @file What a delivery (an `ensureField` with a `delivery` param) writes over a stored field. Field
 * ymls are written key by key as sent, so the rules sit here by field type: which key is a list
 * that merges additively (the items of an enumeration), and which key a delivery writes only when it
 * creates the field, because from then on it belongs to the instance (the format of a serial). A
 * dock sends its list entries and nothing else.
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

/** The params that only name the field; a dock keeps these and its list keys. */
const FIELD_IDENTITY_KEYS: ReadonlySet<string> = new Set(['_hid', 'name', 'bundle', 'bundleHid', 'delivery', '_sourcePath']);

/**
 * The params a delivery amounts to over the stored field, for the writer and the change detection
 * alike: each list key holds the stored list with the delivered entries merged in, and the keys
 * written on a create only are left out. A dock keeps nothing but the identity and its list keys,
 * so the field type, the label and every other key of the field are neither written nor compared.
 */
export function deliveredFieldParams(
    stored: Readonly<Record<string, unknown>>,
    params: IMigrationOperationParams,
    delivery: DeliveryMode,
): IMigrationOperationParams {
    const fieldType = String(stored.fieldType ?? params.fieldType ?? '');
    const lists = fieldListsOf(fieldType);
    const createOnly = Object.hasOwn(FIELD_CREATE_ONLY_KEYS, fieldType) ? FIELD_CREATE_ONLY_KEYS[fieldType] : [];

    const effective: IMigrationOperationParams = {};
    for (const [key, value] of Object.entries(params)) {
        const list = Object.hasOwn(lists, key) ? lists[key] : undefined;
        if (list && isConfigurationListShaped(list, value)) {
            effective[key] = mergeConfigurationList(list, stored[key], value, delivery);
        } else if (FIELD_IDENTITY_KEYS.has(key) || (delivery === 'owner' && !createOnly.includes(key))) {
            effective[key] = value;
        }
    }
    return effective;
}
