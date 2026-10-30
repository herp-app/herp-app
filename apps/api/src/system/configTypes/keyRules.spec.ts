import { EMPTINESS, clearedShapeOf, keyUpdateOf, writesOnCreate, type Emptiness, type IConfigKeyRule } from './keyRules.js';

/**
 * @file The key rules of the config type registry: each Emptiness answers exactly what the legacy
 * writer it is named after tests, and the update / create predicates combine them as documented
 * (undefined is never written, `omit` never on create, a createDefault rule is not a create rule).
 */

const SHAPES: Array<[string, unknown]> = [
    ['undefined', undefined], ['null', null], ['""', ''], ['0', 0], ['false', false], ['true', true],
    ['"v"', 'v'], ['7', 7], ['[]', []], ['[1]', [1]], ['{}', {}], ['{a}', { a: 1 }],
];

/** Which shapes each Emptiness calls empty, transcribed from the legacy writers' own tests. */
const EXPECTED: Record<Emptiness, Array<string>> = {
    falsy: ['undefined', 'null', '""', '0', 'false'],
    noKeys: ['undefined', 'null', '""', '0', 'false', 'true', '7', '[]', '{}'],
    falsyOrNoKeys: ['undefined', 'null', '""', '0', 'false', '[]', '{}'],
    nullOrEmptyString: ['null', '""'],
    workflowEmpty: ['undefined', 'null', '""', 'false', '[]'],
    notNonEmptyArray: ['undefined', 'null', '""', '0', 'false', 'true', '"v"', '7', '[]', '{}', '{a}'],
};

describe('config key rules', () => {

    it.each(Object.keys(EXPECTED) as Array<Emptiness>)('%s calls exactly the legacy writer\'s shapes empty', (emptiness) => {
        const empty = SHAPES.filter(([, value]) => EMPTINESS[emptiness](value)).map(([label]) => label);
        expect(empty).toEqual(EXPECTED[emptiness]);
    });

    it('an update skips undefined, writes by default and deletes a cleared shape', () => {
        const plain: IConfigKeyRule = { key: 'k' };
        const cleared: IConfigKeyRule = { key: 'k', keepEmpty: 'nullOrEmptyString' };
        expect(keyUpdateOf(plain, {})).toBe('skip');
        expect(keyUpdateOf(plain, { k: undefined })).toBe('skip');
        expect(keyUpdateOf(plain, { k: null })).toBe('write');
        expect(keyUpdateOf({ key: 'k', keepEmpty: true }, { k: '' })).toBe('write');
        expect(keyUpdateOf(cleared, { k: '' })).toBe('delete');
        expect(keyUpdateOf(cleared, { k: 0 })).toBe('write');
        expect(clearedShapeOf(plain)).toBeUndefined();
        expect(clearedShapeOf({ key: 'k', keepEmpty: true })).toBeUndefined();
        expect(clearedShapeOf(cleared)).toBe('nullOrEmptyString');
    });

    it('a create writes truthy by default, defined, never with omit, and leaves out an Emptiness match', () => {
        const writes = (rule: IConfigKeyRule): Array<string> => SHAPES.filter(([, value]) => writesOnCreate(rule, value)).map(([label]) => label);
        expect(writes({ key: 'k' })).toEqual(['true', '"v"', '7', '[]', '[1]', '{}', '{a}']);
        expect(writes({ key: 'k', onCreate: 'defined' })).toEqual(SHAPES.slice(1).map(([label]) => label));
        expect(writes({ key: 'k', onCreate: 'omit' })).toEqual([]);
        expect(writes({ key: 'k', onCreate: 'nullOrEmptyString' })).toEqual(['0', 'false', 'true', '"v"', '7', '[]', '[1]', '{}', '{a}']);
        expect(writes({ key: 'k', onCreate: 'workflowEmpty' })).toEqual(['0', 'true', '"v"', '7', '[1]', '{}', '{a}']);
    });
});
