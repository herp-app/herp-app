import _ from 'lodash';
import type { IRequirement } from 'herp-types';
import { FEATURE_HID_PREFIX, FEATURE_KEY, isHid, isHidOfType } from 'herp-types';

/**
 * @file The check of what a unit needs from other units (`requires`), shared by the bundle schema and
 * the feature schema. A unit is the core of a bundle or one feature of it. An entry names a bundle
 * by its hid and, for a feature, the hid of that feature. Pure: no schema and no service, so every
 * layer can ask it. A hid must be whole: the right type and an id part of 24 lower-case hex digits.
 * An empty `requires:` key of a yml parses to null and means no list, see withoutNullRequires. The
 * field of the two schemas is in requiresField.ts.
 */

const ENTRY_KEYS: ReadonlyArray<string> = ['bundle', FEATURE_KEY, 'label'];

/** Whether the value is a whole hid of the given type. isHidOfType alone only compares the prefix. */
function isWholeHidOfType(value: unknown, type: string): boolean {
    return isHid(value) && isHidOfType(value, type);
}

/** A unit as one text, to compare two of them. */
function unitKey(unit: IRequirement): string {
    return `${unit.bundle}|${unit.feature ?? ''}`;
}

/**
 * What is wrong with a `requires` list, one line per problem. No list is fine.
 *
 * @param self the unit that declares the list, when it is known: a unit never needs itself
 */
export function requirementProblems(requires: unknown, self?: IRequirement): Array<string> {
    if (requires === undefined || requires === null) {
        return [];
    }
    if (!Array.isArray(requires)) {
        return ['requires is not a list'];
    }

    const problems: Array<string> = [];
    const seen = new Set<string>();
    requires.forEach((entry: unknown, index) => {
        const at = `requires[${index}]`;
        if (!_.isPlainObject(entry)) {
            problems.push(`${at} is not an entry with a bundle`);
            return;
        }
        const { bundle, feature, label } = entry as Record<string, unknown>;
        const before = problems.length;

        for (const key of Object.keys(entry as Record<string, unknown>)) {
            if (!ENTRY_KEYS.includes(key)) {
                problems.push(`${at}: unknown key ${JSON.stringify(key)}`);
            }
        }
        if (!isWholeHidOfType(bundle, 'Bundle')) {
            problems.push(`${at}: bundle ${JSON.stringify(String(bundle))} is not the hid of a bundle`);
        }
        if (feature !== undefined && !isWholeHidOfType(feature, FEATURE_HID_PREFIX)) {
            problems.push(`${at}: feature ${JSON.stringify(String(feature))} is not the hid of a feature`);
        }
        if (label !== undefined && typeof label !== 'string') {
            problems.push(`${at}: label is not a text`);
        }
        if (problems.length > before) {
            return;
        }

        const unit = unitKey({ bundle: String(bundle), feature: feature === undefined ? undefined : String(feature) });
        if (self && unit === unitKey(self)) {
            problems.push(`${at} names the unit itself`);
        } else if (seen.has(unit)) {
            problems.push(`${at} lists a unit a second time`);
        }
        seen.add(unit);
    });
    return problems;
}

/**
 * The data a fresh build takes: a copy without the key when `requires` is null. A yml with an empty
 * `requires:` key parses to null, and the field refuses null in a fresh build. An update build must
 * get the data as sent: there a null empties the field.
 */
export function withoutNullRequires<T extends { requires?: unknown }>(data: T): T {
    if (data?.requires !== null) {
        return data;
    }
    const copy = { ...data };
    delete copy.requires;
    return copy;
}
