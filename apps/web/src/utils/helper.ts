import { colors } from "@mui/material";
import type { HerpId, IBundle, IValues } from "herp-types";
import _ from "lodash";
import * as Colors from '@mui/material/colors';

/**
 * Checks if a object is of an typescript type via an unique key
 *  @param varToBeChecked a object to check
 *  @param propertyToCheckFor a property of the type the object must have 
 */
 export const isOfType = <T>(
    varToBeChecked: any,
    propertyToCheckFor: keyof T | ((value: T) => boolean),
    value?: any | undefined,
): varToBeChecked is T => {
    if (typeof propertyToCheckFor=== "function") {
        return propertyToCheckFor(varToBeChecked as T);
    }

    if (varToBeChecked === undefined || varToBeChecked === null) {
        return false;
    }
    if (value === undefined) {
        return (varToBeChecked as T)[propertyToCheckFor] !== undefined;
    }

    return (varToBeChecked as T)[propertyToCheckFor] === value;
};


export const getLabelKey = (item: IValues, labelField?: string, auto: boolean = false) => {
        const detector = (object: IValues, labelFragment: string) => {
            if (_.has(object, labelFragment)) {
                return labelFragment;
            }
            return undefined;
        }

        if (labelField && detector(item, labelField)) {
            return detector(item, labelField);
        }

        if (!auto) {
            return undefined;
        }

        if (detector(item, "title")) return detector(item, "title");
        if (detector(item, "label")) return detector(item, "label");
        if (detector(item, "name")) return detector(item, "name");
        if (detector(item, "email")) return detector(item, "email");
        if (detector(item, "number")) return detector(item, "number");

        // Last-resort: pick the first own enumerable string field that
        // looks displayable. Skips system fields (anything `_`-prefixed
        // plus the standard createdBy/At, updatedBy/At, deleted, type),
        // empty strings, and hid-shaped values (those carry no
        // user-facing text). Object.keys preserves insertion order,
        // which on API responses mirrors the schema's field order —
        // good enough to show *something* sensible without forcing the
        // entity author to set a `labelField`.
        const systemFields = new Set(["createdBy", "createdAt", "updatedBy", "updatedAt", "deleted", "type"]);
        for (const key of Object.keys(item)) {
            if (key.startsWith("_")) continue;
            if (systemFields.has(key)) continue;
            const value = (item as Record<string, unknown>)[key];
            if (typeof value !== "string") continue;
            if (value.length === 0) continue;
            if (isValidHid(value)) continue;
            return key;
        }
}


/** Default character limit of `getLabel`: a label is a line, not a document. */
export const LABEL_MAX_LENGTH = 160;

/**
 * Human-readable label of a document: the configured `labelField`(s), else the
 * label the API resolved from the entity's reference label template (`_label`),
 * else the title/label/name heuristic of `getLabelKey`. `maxLength` caps the result
 * (default 160 characters, `-1` shows everything) — the last-resort fallback
 * can land on a long string field (a serialized document, say), and every
 * caller may override the limit.
 */
export const getLabel = (item: IValues, labelField?: string, separator: string = ", ", maxLength: number = LABEL_MAX_LENGTH) => {
    const limit = (label: string) => maxLength >= 0 && label.length > maxLength
        ? label.slice(0, maxLength).trimEnd() + "…"
        : label;

    const labelDetector = (object: IValues, labelFragment?: string, auto: boolean = false): string => {
        const foundLabel = getLabelKey(object, labelFragment, auto);

        if (foundLabel) {
            return String(_.get(object, foundLabel));
        }
    
        return "";
    }

    let labelParts: Array<string> = [];

    if (labelField) {
        const labelFields = labelField.split(",").map(part => part.trim());
        for (const labelField of labelFields) {
            let labelToAdd = labelDetector(item, labelField);
            if (labelToAdd) {
                labelParts.push(labelToAdd);
            }
        }
    }

    if (labelParts.length > 0) {
        return limit(labelParts.join(separator));
    }

    if (typeof item._label === "string" && item._label.length > 0) {
        return limit(item._label);
    }

    return limit(labelDetector(item, undefined, true));
}

/**
 * Extract a hid string out of any of the shapes a backend reference can
 * land in on the client:
 *   - bare hid string (`"Menu.xxx"`)
 *   - populated IValues with `_hid: "Menu.xxx"`
 *   - populated IValues whose `_hid` is itself a wrapper (recurses)
 *
 * Returns `""` for shapes that don't carry an extractable hid (e.g.
 * `undefined`, plain `{}`, numbers) — callers can guard with
 * `getHid(x) || undefined` when they need to distinguish "no hid" from
 * "empty string". `isValidHid` is the stricter cousin for "is this a
 * fully-formed hid".
 *
 * Before the ReferenceValue refactor this also unwrapped a
 * `{ _type, _objectId, _value }` HerpId-serialized blob and called
 * `.toString()` on String-subclass instances (the old ReferenceValue
 * shape). The backend now emits primitive `_hid` strings on the wire,
 * so those branches are gone.
 */
export function getHid (object: unknown): string {
    if (object === null || object === undefined) return "";
    if (typeof object === "string") return object;
    if (typeof object !== "object") return "";
    const obj = object as { _hid?: unknown };
    if (obj._hid !== undefined && obj._hid !== object) {
        // Recurse — `_hid` may itself be a string or a populated object
        // (e.g. a populated entity inside a form payload).
        const nested = getHid(obj._hid);
        if (nested) return nested;
    }
    return "";
}

/**
 * Is `value` a fully-formed herp content hid? Hids look like
 * `<TypePrefix>.<24-char hex objectId>` — e.g. `Field__string.6179165c20…`
 * or `Content__bundle__entity.68d521ab…`. Partial / typed-in-progress
 * strings (`Field__string.abc`, `Content`) come back `false`.
 *
 * Used by network-fetch sites that don't want to fire requests against
 * half-typed hids (results in 500 / 404 noise + risks unmount races when
 * the briefly-returned `undefined` from the query toggles the renderer's
 * tree shape).
 */
export function isValidHid(value: unknown): value is string {
    if (typeof value !== 'string' || !value) return false;
    // Allow tempHids the designer uses (`__tmp_…` / `__sim_…`) — those go
    // through their own resolution path, not REST.
    if (value.startsWith('__tmp_') || value.startsWith('__sim_')) return true;
    return /^[A-Za-z][A-Za-z0-9_]*\.[a-f0-9]{24}$/.test(value);
}


export function getBundleName (object: string | IBundle): string {
    return isOfType<IBundle>(object, "_hid") ? object.name
            : object.toString();
}

/**
 * Parses a content type string like "Content__bundle__entity" into its parts.
 * Returns undefined if the string is not a valid content type.
 */
export function parseContentType(contentType: string): {bundle: string; entity: string} | undefined {
    const parts = contentType.split('__');
    if (parts.length === 3 && parts[0] === 'Content') {
        return {bundle: parts[1], entity: parts[2]};
    }
    return undefined;
}

export function deepOmit(obj: IValues, keysToOmit: Array<string>, where?: (key: string, value: unknown) => boolean): IValues {
    var keysToOmitIndex =  _.keyBy(Array.isArray(keysToOmit) ? keysToOmit : [keysToOmit] ); // create an index object of the keys that should be omitted
  
    function omitFromObject(obj2: IValues): IValues { // the inner function which will be called recursively
      return _.transform(obj2, function(result, value, key) { // transform to a new object
        if (key in keysToOmitIndex) { // if the key is in the index skip it
          if (where && where(key, value)) {
            return;
          }
          if (!where) return;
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



export function capitalizeFirstLetter(string: string): string {
    return string.charAt(0).toUpperCase() + string.slice(1);
}


export function eachValueDeep<T extends IValues>(obj: T, alter: (value: unknown) => unknown): T {
    const runner = (value: unknown): unknown => {
        if (Array.isArray(value)) {
            return _.map(value, (val) => runner(val));
        } 
        
        if (typeof value === "object" && value) {
            let output: {[key: string]: unknown} = {};
            for (const [key, item] of Object.entries(value)) {
                output[key] = runner(item);
            }
            return output;
        }
        
        return alter(value);
    }

    return runner(obj) as T;
}


export async function generateChecksum(object: any) {
    // Convert object to a JSON string
    const jsonString = JSON.stringify(object);

    // Encode the JSON string as a Uint8Array
    const encoder = new TextEncoder();
    const data = encoder.encode(jsonString);

    // Create a hash using SHA-256
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);

    // Convert the hash buffer to a hexadecimal string
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(byte => byte.toString(16).padStart(2, '0')).join('');

    return hashHex;
}

const muiColors = Colors as { [key: string]: { [key: string | number]: string } };


export function resolvePersonaColor(color: string | undefined, mode: 'light' | 'dark', palette: { primary: { main: string }; secondary: { main: string } }): string {
    if (!color) return colors.grey[400]!;
    if (color.startsWith('#')) return color;
    const level = mode === 'dark' ? 700 : 300;
    switch (color) {
        case 'primary': return palette.primary.main;
        case 'secondary': return palette.secondary.main;
        default: return muiColors[color]?.[level] ?? Colors.grey[level]!;
    }
}