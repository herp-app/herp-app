import type { IMigrationOperationParams } from 'herp-types';
import { isConfigurationListShaped, mergeConfigurationList, type DeliveryMode } from '../../configTypes/configurationListMerge.js';
import { fieldCreateOnlyKeysOf, fieldListsOf } from '../../fields/fieldDeliveryRules.js';

/**
 * @file What a delivery (an `ensureField` with a `delivery` param) writes over a stored field. Field
 * ymls are written key by key as sent. Which key of a field type is a list that merges additively,
 * and which key a delivery writes only when it creates the field, is said on the side of the
 * fields (fields/fieldDeliveryRules). A dock sends its list entries and nothing else.
 */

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
    const createOnly = fieldCreateOnlyKeysOf(fieldType);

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
