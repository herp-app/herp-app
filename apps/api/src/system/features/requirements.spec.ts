import type { IRequirement } from 'herp-types';
import { requirementProblems, withoutNullRequires } from './requirements.js';

/**
 * @file What is wrong with the `requires` list of a bundle or a feature: an entry names a bundle by
 * its hid and optionally one feature of it, a unit is listed once and never needs itself. And the
 * data a fresh build takes: an empty `requires:` key of a yml (null) is no list.
 */

const OWN_BUNDLE = 'Bundle.6b0c9dc5ca24059368734e15';
const OTHER_BUNDLE = 'Bundle.6b0c9dc5138f5fad0053a747';
const OWN_FEATURE = 'Feature.6b0c9dc4af1ef5ae44d841aa';
const OTHER_FEATURE = 'Feature.6b0c9dc4b424acbe3e527323';

/** The hid with its id part in upper case. */
function upperCaseHex(hid: string): string {
    const [type, hex] = hid.split('.');
    return `${type}.${hex.toUpperCase()}`;
}

/** Broken on purpose: the prefix fits, but the id part is one digit short or in upper case. */
const CUT_OFF_BUNDLE = OTHER_BUNDLE.slice(0, -1);
const UPPER_CASE_BUNDLE = upperCaseHex(OTHER_BUNDLE);
const CUT_OFF_FEATURE = OTHER_FEATURE.slice(0, -1);
const UPPER_CASE_FEATURE = upperCaseHex(OTHER_FEATURE);

/** The core of the own bundle, and a feature of it, as the units that declare. */
const CORE: IRequirement = { bundle: OWN_BUNDLE };
const FEATURE: IRequirement = { bundle: OWN_BUNDLE, feature: OWN_FEATURE };

describe('requirementProblems', () => {

    it('accepts no list, an empty list and well-formed entries', () => {
        expect(requirementProblems(undefined, CORE)).toEqual([]);
        expect(requirementProblems([], CORE)).toEqual([]);
        expect(requirementProblems([
            { bundle: OTHER_BUNDLE },
            { bundle: OTHER_BUNDLE, feature: OTHER_FEATURE, label: 'Other › Extra' },
        ], CORE)).toEqual([]);
    });

    it('accepts null, which is what an empty `requires:` key of a yml parses to', () => {
        expect(requirementProblems(null, CORE)).toEqual([]);
    });

    it('lets a feature need the core of its own bundle and another feature of it', () => {
        expect(requirementProblems([{ bundle: OWN_BUNDLE }, { bundle: OWN_BUNDLE, feature: OTHER_FEATURE }], FEATURE)).toEqual([]);
    });

    it('refuses a value that is no list and an entry that is no object', () => {
        expect(requirementProblems({ bundle: OTHER_BUNDLE }, CORE)).toEqual(['requires is not a list']);
        expect(requirementProblems(['x'], CORE)).toEqual(['requires[0] is not an entry with a bundle']);
    });

    it('refuses a bundle that is no Bundle hid and a feature that is no Feature hid', () => {
        expect(requirementProblems([{ bundle: 'masterdata' }], CORE)).toEqual(['requires[0]: bundle "masterdata" is not the hid of a bundle']);
        expect(requirementProblems([{ bundle: OTHER_FEATURE }], CORE)).toEqual([`requires[0]: bundle "${OTHER_FEATURE}" is not the hid of a bundle`]);
        expect(requirementProblems([{ feature: OTHER_FEATURE }], CORE)).toEqual(['requires[0]: bundle "undefined" is not the hid of a bundle']);
        expect(requirementProblems([{ bundle: OTHER_BUNDLE, feature: OTHER_BUNDLE }], CORE))
            .toEqual([`requires[0]: feature "${OTHER_BUNDLE}" is not the hid of a feature`]);
    });

    it.each(['Bundle.masterdata', 'Bundle.', CUT_OFF_BUNDLE, UPPER_CASE_BUNDLE])('refuses the bundle "%s": its prefix fits, but it is no whole hid', (bundle) => {
        expect(requirementProblems([{ bundle }], CORE)).toEqual([`requires[0]: bundle "${bundle}" is not the hid of a bundle`]);
    });

    it.each(['Feature.x', 'Feature.', CUT_OFF_FEATURE, UPPER_CASE_FEATURE])('refuses the feature "%s": its prefix fits, but it is no whole hid', (feature) => {
        expect(requirementProblems([{ bundle: OTHER_BUNDLE, feature }], CORE)).toEqual([`requires[0]: feature "${feature}" is not the hid of a feature`]);
    });

    it('does not take a hid in upper case for another unit', () => {
        // Compared as written, it would be no second listing and not the unit itself.
        expect(requirementProblems([{ bundle: OTHER_BUNDLE }, { bundle: UPPER_CASE_BUNDLE }], CORE))
            .toEqual([`requires[1]: bundle "${UPPER_CASE_BUNDLE}" is not the hid of a bundle`]);
        expect(requirementProblems([{ bundle: upperCaseHex(OWN_BUNDLE) }], CORE))
            .toEqual([`requires[0]: bundle "${upperCaseHex(OWN_BUNDLE)}" is not the hid of a bundle`]);
    });

    it('refuses a label that is no text and a key it does not know', () => {
        expect(requirementProblems([{ bundle: OTHER_BUNDLE, label: 5 }], CORE)).toEqual(['requires[0]: label is not a text']);
        expect(requirementProblems([{ bundle: OTHER_BUNDLE, version: '1.0.0' }], CORE)).toEqual(['requires[0]: unknown key "version"']);
    });

    it('refuses a unit listed twice', () => {
        expect(requirementProblems([{ bundle: OTHER_BUNDLE }, { bundle: OTHER_BUNDLE, label: 'again' }], CORE))
            .toEqual(['requires[1] lists a unit a second time']);
        expect(requirementProblems([{ bundle: OTHER_BUNDLE, feature: OTHER_FEATURE }, { bundle: OTHER_BUNDLE }], CORE)).toEqual([]);
    });

    it('refuses a unit that needs itself', () => {
        expect(requirementProblems([{ bundle: OWN_BUNDLE }], CORE)).toEqual(['requires[0] names the unit itself']);
        expect(requirementProblems([{ bundle: OWN_BUNDLE, feature: OWN_FEATURE }], FEATURE)).toEqual(['requires[0] names the unit itself']);
    });

    it('reports every problem of a list', () => {
        expect(requirementProblems([{ bundle: 'x' }, { bundle: OTHER_BUNDLE, label: 5 }], CORE)).toHaveLength(2);
    });
});

describe('withoutNullRequires', () => {

    it('gives a copy without the key for a null list and leaves the data as it was', () => {
        const data = { name: 'parcels', requires: null };
        const copy = withoutNullRequires(data);
        expect(Object.keys(copy)).toEqual(['name']);
        expect(copy.name).toBe('parcels');
        expect(data).toStrictEqual({ name: 'parcels', requires: null });
    });

    it('hands on data with a list, with an empty list and without the key', () => {
        for (const data of [{ name: 'parcels', requires: [{ bundle: OTHER_BUNDLE }] }, { name: 'parcels', requires: [] }, { name: 'parcels' }]) {
            expect(withoutNullRequires(data)).toBe(data);
        }
    });

    it('hands on no data', () => {
        expect(withoutNullRequires(undefined)).toBeUndefined();
    });
});
