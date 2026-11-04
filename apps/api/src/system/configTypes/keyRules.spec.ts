import HerpId from '../utils/idProvider/IdProvider.js';
import { EMPTINESS, clearedShapeOf, designerParamOf, keyUpdateOf, writesOnCreate, type Emptiness, type IConfigKeyRule } from './keyRules.js';

/**
 * @file The key rules of the config type registry: each Emptiness answers exactly what the former
 * writer it is named after tested, and the update / create predicates combine them as documented
 * (undefined is never written, `omit` never on create, a createDefault rule is not a create rule).
 * A designer param is sent as given, a hid reference as its string, and a list of hid references
 * (`reference: 'each'`) item by item, exactly as the hand-written form / display builders mapped
 * their `actions`.
 */

const SHAPES: Array<[string, unknown]> = [
    ['undefined', undefined], ['null', null], ['""', ''], ['0', 0], ['false', false], ['true', true],
    ['"v"', 'v'], ['7', 7], ['[]', []], ['[1]', [1]], ['{}', {}], ['{a}', { a: 1 }],
];

/** Which shapes each Emptiness calls empty, transcribed from the former writers' own tests. */
const EXPECTED: Record<Emptiness, Array<string>> = {
    falsy: ['undefined', 'null', '""', '0', 'false'],
    noKeys: ['undefined', 'null', '""', '0', 'false', 'true', '7', '[]', '{}'],
    falsyOrNoKeys: ['undefined', 'null', '""', '0', 'false', '[]', '{}'],
    nullOrEmptyString: ['null', '""'],
    workflowEmpty: ['undefined', 'null', '""', 'false', '[]'],
    notNonEmptyArray: ['undefined', 'null', '""', '0', 'false', 'true', '"v"', '7', '[]', '{}', '{a}'],
};

describe('config key rules', () => {

    it.each(Object.keys(EXPECTED) as Array<Emptiness>)('%s calls exactly the former writer\'s shapes empty', (emptiness) => {
        const empty = SHAPES.filter(([, value]) => EMPTINESS[emptiness](value)).map(([label]) => label);
        expect(empty).toEqual(EXPECTED[emptiness]);
    });

    it('an update skips undefined, writes by default and deletes a null or a cleared shape', () => {
        const plain: IConfigKeyRule = { key: 'k' };
        const cleared: IConfigKeyRule = { key: 'k', keepEmpty: 'nullOrEmptyString' };
        expect(keyUpdateOf(plain, {})).toBe('skip');
        expect(keyUpdateOf(plain, { k: undefined })).toBe('skip');
        expect(keyUpdateOf(plain, { k: null })).toBe('delete');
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

    describe('designer params', () => {

        type Reference = { toString(): string } | null | undefined;
        const menu = new HerpId('Menu.6ae0c0360d9019a408145560');
        const sibling = 'Menu.6ae0c03f4a1d32354cd3aca7';
        // The hand-written builders: `entity: values.entity?.toString()`, `actions: values.actions?.map(a => a?.toString())`.
        const legacyReference = (value: Reference): string | undefined => value?.toString();
        const legacyEach = (value: Array<Reference> | null | undefined): Array<string | undefined> | undefined => value?.map((item) => item?.toString());

        it('sends a value without a reference rule as given', () => {
            const list = [menu, null];
            expect(designerParamOf({ key: 'k' }, list)).toBe(list);
            expect(designerParamOf({ key: 'k' }, null)).toBeNull();
            expect(designerParamOf({ key: 'k' }, undefined)).toBeUndefined();
        });

        it.each<[string, Reference]>([['undefined', undefined], ['null', null], ['a HerpId', menu], ['a string', sibling]])(
            'sends a single reference of %s as the hand-written builders did', (_label, value) => {
                expect(designerParamOf({ key: 'k', reference: true }, value)).toStrictEqual(legacyReference(value));
            });

        it.each<[string, Array<Reference> | null | undefined]>([
            ['undefined', undefined], ['null', null], ['[]', []], ['[HerpId, null]', [menu, null]], ['[HerpId, undefined]', [menu, undefined]], ['strings', [sibling, String(menu)]],
        ])('sends a list of references (%s) item by item as the hand-written builders did', (_label, value) => {
            const rule: IConfigKeyRule = { key: 'actions', reference: 'each' };
            expect(designerParamOf(rule, value)).toStrictEqual(legacyEach(value));
        });

        it('maps a list of references into a new list, and refuses a value that is no list', () => {
            const list = [menu, null];
            const rule: IConfigKeyRule = { key: 'actions', reference: 'each' };
            expect(designerParamOf(rule, list)).toStrictEqual([String(menu), undefined]);
            expect(list).toStrictEqual([menu, null]);
            expect(() => designerParamOf(rule, sibling)).toThrow('Key "actions" lists hid references, but its value is no list');
            expect(() => designerParamOf(rule, { 0: sibling })).toThrow('its value is no list');
        });
    });
});
