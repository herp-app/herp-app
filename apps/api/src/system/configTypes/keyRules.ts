import type { IMigrationOperationParams } from 'herp-types';
import { isConfigurationListShaped, mergeConfigurationList, type DeliveryMode, type ConfigurationListKind } from './configurationListMerge.js';

/**
 * @file How a configuration type writes each persisted key: the per-type quirks of the
 * `ensure<Type>` operations, kept as data. A rule says when an update deletes a key instead
 * of writing it, when a create leaves a key out, which default a create fills in and how a designer
 * save builds the key's param (a hid reference, or a list of them, as strings), and whether the key
 * holds a configuration list a delivery merges additively instead of writing it. Pure: the generic operations and
 * the registry evaluate it.
 */

/**
 * The shapes of "empty" a key rule can name. Each entry gives the exact test an old per-type writer
 * used, and some keys that use it:
 * - `falsy`: `!v` (view defaultFilter / defaultSort);
 * - `noKeys`: `!(v && Object.keys(v).length > 0)` (form / display contextSchema);
 * - `falsyOrNoKeys`: `!v || (object && no keys)` (the optional assetType keys);
 * - `nullOrEmptyString`: `v === null || v === ''` (the optional fieldWidgetType keys);
 * - `workflowEmpty`: undefined, null, `''`, false or `[]` (the optional workflow keys);
 * - `notNonEmptyArray`: anything but a non-empty array (view predefinedFilters).
 */
export type Emptiness = 'falsy' | 'noKeys' | 'falsyOrNoKeys' | 'nullOrEmptyString' | 'workflowEmpty' | 'notNonEmptyArray';

export const EMPTINESS: Readonly<Record<Emptiness, (value: unknown) => boolean>> = {
    falsy: (value) => !value,
    noKeys: (value) => !(value && Object.keys(value as object).length > 0),
    falsyOrNoKeys: (value) => !value || (typeof value === 'object' && Object.keys(value as object).length === 0),
    nullOrEmptyString: (value) => value === null || value === '',
    workflowEmpty: (value) => value === undefined || value === null || value === '' || value === false
        || (Array.isArray(value) && value.length === 0),
    notNonEmptyArray: (value) => !(Array.isArray(value) && value.length > 0),
};

/**
 * One persisted key of a configuration type, besides `_hid`, `type`, `bundle`, `name` and `label`
 * (which every writer handles alike).
 */
export interface IConfigKeyRule {
    key: string;
    /**
     * Update path. `true` (default): a defined param is written as given, and a null deletes the
     * key. An Emptiness: a param of that shape deletes the key as well (a value cleared in a
     * designer).
     */
    keepEmpty?: true | Emptiness;
    /**
     * Create path. `'truthy'` (default): written when the param is truthy. `'defined'`: written
     * whenever it is not undefined. `'omit'`: never written by a create (`deleted` of most types:
     * a delivered soft-deleted document is created live, a known quirk). An Emptiness: left out on a
     * match (undefined is always left out).
     */
    onCreate?: 'truthy' | 'defined' | 'omit' | Emptiness;
    /**
     * Create path: `params[key] ?? createDefault()`, written right after `label`, before the other
     * keys (menu `weight` / `action`, persona `weight`). Excludes `onCreate`.
     */
    createDefault?: () => unknown;
    /**
     * Designer params: `true`, the value is a hid reference, sent as its string. `'each'`: the value
     * is a list of hid references, sent item by item as strings (form / display `actions`). Null or
     * undefined travels as undefined, for the list and for each of its items.
     */
    reference?: true | 'each';
    /** Designer params: never part of a designer save (`deleted` is set by the remove operation). */
    param?: false;
    /**
     * The key holds a configuration list several parties add to (placements, actions, view columns). An operation
     * of a delivery (`delivery` param) merges the delivered entries into it (configurationListMerge); any other
     * ensure, such as a designer save, writes the key as sent.
     */
    merge?: ConfigurationListKind;
}

/** The `delivery` param of an operation: who delivers it, when a delivery does. */
export function deliveryModeOf(params: IMigrationOperationParams): DeliveryMode | undefined {
    return params.delivery === 'owner' || params.delivery === 'dock' ? params.delivery : undefined;
}

/**
 * Why a dock fails on a document that is not there: a dock adds to a document of another party and
 * never creates it.
 */
export function missingDockTarget(noun: string, name: string, bundle: string): string {
    return `${noun} "${name}" does not exist in bundle "${bundle}" — a dock only adds to a document `
        + `another party delivers and never creates it. Install the app that delivers it first`;
}

/**
 * The params a delivery amounts to over the stored document, for the writers and the change
 * detection alike: each list key holds the stored list with the delivered entries merged in. A
 * dock sends nothing else — its label and every other key are dropped, so none of the document's
 * own keys is written or compared.
 */
export function deliveredParams(
    rules: ReadonlyArray<IConfigKeyRule>,
    stored: Readonly<Record<string, unknown>>,
    params: IMigrationOperationParams,
    delivery: DeliveryMode,
): IMigrationOperationParams {
    const effective: IMigrationOperationParams = { ...params };
    if (delivery === 'dock') {
        delete effective.label;
    }
    for (const rule of rules) {
        const value = params[rule.key];
        if (rule.merge && isConfigurationListShaped(rule.merge, value)) {
            effective[rule.key] = mergeConfigurationList(rule.merge, stored[rule.key], value, delivery);
        } else if (delivery === 'dock') {
            delete effective[rule.key];
        }
    }
    return effective;
}

/** What an update does with one key: leave it alone, write the param, or delete the key. */
export type KeyUpdate = 'skip' | 'write' | 'delete';

export function keyUpdateOf(rule: IConfigKeyRule, params: IMigrationOperationParams): KeyUpdate {
    const value = params[rule.key];
    if (value === undefined) {
        return 'skip';
    }
    // A null is a cleared key, whatever the rule: no yml keeps `key: null`.
    if (value === null) {
        return 'delete';
    }
    if (rule.keepEmpty !== undefined && rule.keepEmpty !== true && EMPTINESS[rule.keepEmpty](value)) {
        return 'delete';
    }
    return 'write';
}

/** Whether a create writes the key (rules with a `createDefault` are written before, unconditionally). */
export function writesOnCreate(rule: IConfigKeyRule, value: unknown): boolean {
    const onCreate = rule.onCreate ?? 'truthy';
    if (onCreate === 'omit' || value === undefined) {
        return false;
    }
    if (onCreate === 'truthy') {
        return Boolean(value);
    }
    if (onCreate === 'defined') {
        return true;
    }
    return !EMPTINESS[onCreate](value);
}

/** The Emptiness a cleared param of the key has, when an update deletes the key for it. */
export function clearedShapeOf(rule: IConfigKeyRule): Emptiness | undefined {
    return rule.keepEmpty === undefined || rule.keepEmpty === true ? undefined : rule.keepEmpty;
}

/** A hid reference as its string; null or undefined as undefined (`value?.toString()`). */
function referenceString(value: unknown): string | undefined {
    return value === undefined || value === null ? undefined : String(value);
}

/**
 * The designer param of a key's value: as given, or by its `reference` rule a hid as its string or
 * a list of hids item by item. A value of an `'each'` key that is no list throws, as the
 * hand-written builders' `actions?.map(…)` did.
 */
export function designerParamOf(rule: IConfigKeyRule, value: unknown): unknown {
    if (!rule.reference) {
        return value;
    }
    if (rule.reference === true || value === undefined || value === null) {
        return referenceString(value);
    }
    if (!Array.isArray(value)) {
        throw new Error(`Key "${rule.key}" lists hid references, but its value is no list`);
    }
    return value.map(referenceString);
}
