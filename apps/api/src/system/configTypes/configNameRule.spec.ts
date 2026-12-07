import { configNameProblems } from './configNames.js';
import { isConfigName, shown } from './configNameRule.js';

/**
 * @file The rule a config name keeps, as a check of one value: letters, digits, `_` and `-` pass,
 * also as a number. Anything else is no name, an absent value included: a value that is not there
 * names no file and no folder. The check and configNameProblems agree on every value that is there.
 * And how a value reads in a message of a writer (shown): a text, a number or a flag is
 * JSON-quoted, so a line break in it stays inside the quotes. Anything else is named by its type.
 */

const NAMES: Array<unknown> = ['tracking', 'form_addresses', 'masterdata-management', 'de', 'A1', 2024, 0, -1, 'migrations'];

const NON_NAMES: Array<unknown> = [
    '../escaped', 'sub/probe', 'sub\\probe', '.hidden', '', ' ', 'two words', 'pricing.herp.app', 'Straße', 'probe\n',
    1.5, true, false, undefined, null, [], ['probe'], {}, { name: 'probe' },
];

describe('isConfigName', () => {

    it.each(NAMES)('takes %p', (value) => {
        expect(isConfigName(value)).toBe(true);
    });

    it.each(NON_NAMES)('refuses %p', (value) => {
        expect(isConfigName(value)).toBe(false);
    });

    it('agrees with configNameProblems on every value that is there', () => {
        const present = [...NAMES, ...NON_NAMES].filter((value) => value !== undefined && value !== null);
        for (const value of present) {
            expect([value, configNameProblems({ name: value }, ['name']).length === 0]).toEqual([value, isConfigName(value)]);
        }
    });
});

describe('shown', () => {

    it.each<[unknown, string]>([
        ['tracking', '"tracking"'],
        ['', '""'],
        ['two "words"\n- next line', '"two \\"words\\"\\n- next line"'],
        [2024, '2024'],
        [0, '0'],
        [true, 'true'],
        [false, 'false'],
    ])('quotes the text, number or flag %p as JSON', (value, expected) => {
        expect(shown(value)).toBe(expected);
    });

    it.each<[unknown, string]>([
        [undefined, 'of type undefined'],
        [null, 'of type object'],
        [[], 'of type object'],
        [['tracking'], 'of type object'],
        [{ name: 'tracking' }, 'of type object'],
    ])('names %p by its type', (value, expected) => {
        expect(shown(value)).toBe(expected);
    });
});
