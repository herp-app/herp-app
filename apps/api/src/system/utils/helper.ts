
import type { IValues } from "../fields/BaseCollection.js";
import type { FieldPath } from "../schemas/ISchema.js";
import { getServerConfigs } from "../../serverconfig/index.js";
import HerpId from "./idProvider/IdProvider.js";
import _ from 'lodash';
import {createHash} from "crypto";
import { getHid } from "herp-types";

/**
 * @file Shared api helpers. It holds console logging and hid extraction (`getHid` from the
 * herp-types hid module, `hidOf` and `hidIdPart` for the api's `HerpId` class). It also holds query
 * composition, type checks, deep omit and hashing.
 */

// Console logging
export const consoleLog = function(...args: any[]) {
    /* istanbul ignore next */
    if (getServerConfigs().consoleLogging) {
        console.log.apply(console, arguments);
    }
};

// Console logging
export const consoleError = function(...args: any[]) {
    /* istanbul ignore next */
    if (getServerConfigs().consoleLogging) {
        console.error.apply(console, arguments);
    }
};

// Console logging 
export const consoleWarn = function(...args: any[]) {
    /* istanbul ignore next */
    if (getServerConfigs().consoleLogging) {
        console.warn.apply(console, arguments);
    }
};

/**
 * Extract a bare hid string from a hid-value, whatever shape it arrives in
 * (the herp-types hid module's `getHid`, shared with the web):
 *   - bare hid string (`"Menu.xxx"`)
 *   - populated IValues with `_hid: "Menu.xxx"`
 *   - populated IValues whose `_hid` is itself a wrapper (recurses)
 *
 * Returns `""` for shapes that carry no extractable hid (undefined, plain `{}`,
 * numbers) — guard with `getHid(x) || undefined` when "no hid" must be
 * distinguished from an empty string.
 */
export { getHid };

/**
 * The plain hid of a reference in any of its shapes: a hid string, a HerpId (a user's own `_hid`)
 * or a populated record (see `getHid`). `""` when the value carries none.
 */
export function hidOf(value: unknown): string {
    if (value instanceof HerpId) {
        return value.toString();
    }
    // A populated record or a BaseCollection carries its hid in `_hid`, possibly as a HerpId,
    // which getHid does not know: unwrap here so the HerpId case applies at every level.
    const nested = value !== null && typeof value === "object" ? (value as { _hid?: unknown })._hid : undefined;
    if (nested !== undefined && nested !== value) {
        return hidOf(nested);
    }
    return getHid(value);
}

/**
 * The id part of a reference in any of its shapes. It is the part after the last dot, or the whole
 * value when there is no dot. An object with a `_hid` key, such as a populated record, is read by
 * that `_hid`, one level deep. Any other value is read as `String(value)`, so a HerpId gives its
 * hex and a bare ObjectId gives itself. Null and undefined give `""`.
 */
export function hidIdPart(value: unknown): string {
    if (value === null || value === undefined) { return ""; }
    const raw = typeof value === "object" && "_hid" in value
        ? String((value as { _hid: unknown })._hid)
        : String(value);
    const lastDot = raw.lastIndexOf(".");
    return lastDot >= 0 ? raw.slice(lastDot + 1) : raw;
}

/**
 * Query conditions that must all hold, as one query: the keys of both side by side, or, where both
 * name the same key (the owner field of an own grant, an `$or` of several roles' read filters),
 * both whole under `$and`, so neither replaces the other's condition.
 */
export function allOf(first: Record<string, unknown>, second: Record<string, unknown>): Record<string, unknown> {
    if (!Object.keys(second).some((key) => key in first)) {
        return { ...first, ...second };
    }
    return { $and: [first, second] };
}

/**
 * Checks if a object is of an typescript type via an unique key
 *  @param varToBeChecked a object to check
 *  @param propertyToCheckFor a property of the type the object must have
 */
export const isOfType = <T>(
    varToBeChecked: any,
    propertyToCheckFor: keyof T,
    value?: any | undefined
): varToBeChecked is T => {
    if (value === undefined) {
        if (_.has(varToBeChecked, propertyToCheckFor) || varToBeChecked && typeof varToBeChecked[propertyToCheckFor] === "function") {
            return (varToBeChecked as T)[propertyToCheckFor] !== undefined;
        }

        return false;
    }
    return (varToBeChecked as T)[propertyToCheckFor] === value;
};

export function deepOmit(obj: IValues, keysToOmit: Array<string>, where?: (key: string, value: unknown) => boolean): IValues {
    var keysToOmitIndex =  _.keyBy(Array.isArray(keysToOmit) ? keysToOmit : [keysToOmit] ); // create an index object of the keys that should be omitted
  
    function omitFromObject(obj2: IValues): IValues { // the inner function which will be called recursively
        return _.transform(obj2, function(result, value, key) { // transform to a new object
            if (key in keysToOmitIndex) { // if the key is in the index skip it
                if (where && where(key, value)) {
                    return;
                }
                if (!where) {
                    return;
                }
            }

            if (_.isArray(value)) {
                result[key] = value.map(val => {
                    if (_.isObject(val) && val.constructor === Object) {
                        return omitFromObject(val as IValues);
                    }
                    return val;
                });
                return;
            }
  
            if (_.isObject(value) && value.constructor === Object) {
                result[key] = omitFromObject(value as IValues);
                return;
            }
        
            result[key] = value; // if the key is an object run it through the inner function - omitFromObject
        });
    }
    
    return omitFromObject(obj); // return the inner function result
}


/**
   * Takes IValues and collapses any String-wrapper instances (the legacy
   * ReferenceValue shape) to primitive strings. Post-refactor the new
   * data shape stores references as primitive strings directly, so this
   * helper is a no-op for fresh values; it stays for fixture/snapshot
   * compatibility in resolver specs.
   * @param obj
   * @returns
   */
export function allReferenceValuesToString(obj: IValues): IValues {

    function runner(obj2: IValues): IValues { // the inner function which will be called recursively
        return _.transform(obj2, function(result, value, key) { // transform to a new object
            if (value instanceof String) {
                result[key] = String(value);
                return;
            }

            if (_.isArray(value)) {
                result[key] = value.map(val => {
                    if (_.isObject(val) && val.constructor === Object) {
                        return runner(val as IValues);
                    }
                    return val;
                });
                return;
            }
    
            if (_.isObject(value) && value.constructor === Object) {
                result[key] = runner(value as IValues);
                return;
            }
            
            result[key] = value; // if the key is an object run it through the inner function - omitFromObject
        });
    }
        
    return runner(obj); // return the inner function result
}


export function forEachValueDeep<T extends IValues>(obj: T, callback: (value: unknown, path: FieldPath) => void): T {
    const runner = (value: unknown, path: FieldPath): unknown => {
        if (Array.isArray(value)) {
            return value.forEach((val, i) => runner(val, [...path, i.toString()]));
        } 
            
        if (typeof value === "object" && value) {
                
            for (const [key, item] of Object.entries(value)) {
                runner(item, [...path, key]);
            }
            return;
        }
            
        return callback(value, path);
    };

    return runner(obj, []) as T;
}



export function alterValueByKeyName(obj: IValues, keysToAlter: Array<string>, transform: (key: string, value: unknown) => unknown): IValues {
    var keysToAlterIndex =  _.keyBy(Array.isArray(keysToAlter) ? keysToAlter : [keysToAlter] ); // create an index object of the keys that should be omitted
  
    function runner(obj2: IValues): IValues { // the inner function which will be called recursively
        return _.transform(obj2, function(result, value, key) { // transform to a new object
            if (key in keysToAlterIndex) { // if the key is in the index skip it
                result[key] =  transform(key, value);
                return;
            }

            if (_.isArray(value)) {
                result[key] = value.map(val => {
                    if (_.isObject(val) && val.constructor === Object) {
                        return runner(val as IValues);
                    }
                    return val;
                });
                return;
            }
  
            if (_.isObject(value) && value.constructor === Object) {
                result[key] = runner(value as IValues);
                return;
            }
        
            result[key] = value; // if the key is an object run it through the inner function - omitFromObject
        });
    }
    
    return runner(obj); // return the inner function result
}



export function generateChecksum(object) {
    // Convert object to JSON string
    const jsonString = JSON.stringify(object, Object.keys(object).sort());
    
    // Create a hash using SHA-256
    const hash = createHash('sha256');
    hash.update(jsonString);
    return hash.digest('hex');
}

/**
 * Rewrite every `{ $regex, $options? }` operator object in a query into a
 * `RegExp` for the Mongo driver. The portable filter shape carries the flags
 * as a sibling `$options` string; a RegExp already carries its flags, and Mongo
 * rejects a query that has both ("options set in both $regex and $options"),
 * so the flags move into the RegExp and `$options` is dropped. Without
 * `$options` the match is case-insensitive, as it always was. Operands that are
 * already a RegExp pass through unchanged.
 */
export function rewriteRegexOperators(obj: IValues): IValues {
    const DEFAULT_FLAGS = "i";
    function runner(value: unknown): unknown {
        if (Array.isArray(value)) {
            return value.map(runner);
        }
        if (!_.isObject(value) || value.constructor !== Object) {
            return value;
        }
        const record = value as Record<string, unknown>;
        if ("$regex" in record) {
            const { $regex, $options, ...rest } = record;
            const rewritten = Object.fromEntries(Object.entries(rest).map(([key, entry]) => [key, runner(entry)]));
            if ($regex instanceof RegExp) {
                return { ...rewritten, $regex };
            }
            const flags = typeof $options === "string" && $options.length > 0 ? $options : DEFAULT_FLAGS;
            return { ...rewritten, $regex: new RegExp(String($regex), flags) };
        }
        return Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, runner(entry)]));
    }
    return runner(obj) as IValues;
}
