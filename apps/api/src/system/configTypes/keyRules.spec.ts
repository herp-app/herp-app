import type { IMigrationOperationParams } from 'herp-types';
import HerpId from '../utils/idProvider/IdProvider.js';
import type { DeliveryMode } from './configurationListMerge.js';
import {
    EMPTINESS, applyFeatureKey, clearedShapeOf, deliveredParams, designerParamOf, featureKeyChanges, featureKeyUpdateOf, featureOfNew, keyUpdateOf,
    writesOnCreate,
    type Emptiness, type IConfigKeyRule, type KeyUpdate,
} from './keyRules.js';

/**
 * @file The key rules of the config type registry: each Emptiness calls exactly the shapes listed in
 * EXPECTED empty, and the update / create predicates combine them as documented
 * (undefined is never written, `omit` never on create, a createDefault rule is not a create rule).
 * A designer param is sent as given, a hid reference as its string, and a list of hid references
 * (`reference: 'each'`) item by item, exactly as the hand-written form / display builders mapped
 * their `actions`. The key `feature` has no rule: one function says for every writer what an update
 * does with it. A Feature hid sets it, null or "" deletes it, a missing param leaves it alone. Only
 * an owner delivery deletes it for a missing param, and a dock never touches it. The writers apply
 * that answer to a stored document in place (applyFeatureKey) and read from it the feature a new
 * document belongs to (featureOfNew).
 */

const SHAPES: Array<[string, unknown]> = [
    ['undefined', undefined], ['null', null], ['""', ''], ['0', 0], ['false', false], ['true', true],
    ['"v"', 'v'], ['7', 7], ['[]', []], ['[1]', [1]], ['{}', {}], ['{a}', { a: 1 }],
];

/** Which shapes each Emptiness calls empty, taken from the tests of the old per-type writers. */
const EXPECTED: Record<Emptiness, Array<string>> = {
    falsy: ['undefined', 'null', '""', '0', 'false'],
    noKeys: ['undefined', 'null', '""', '0', 'false', 'true', '7', '[]', '{}'],
    falsyOrNoKeys: ['undefined', 'null', '""', '0', 'false', '[]', '{}'],
    nullOrEmptyString: ['null', '""'],
    workflowEmpty: ['undefined', 'null', '""', 'false', '[]'],
    notNonEmptyArray: ['undefined', 'null', '""', '0', 'false', 'true', '"v"', '7', '[]', '{}', '{a}'],
};

describe('config key rules', () => {

    it.each(Object.keys(EXPECTED) as Array<Emptiness>)('%s calls exactly these shapes empty', (emptiness) => {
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

    describe('the key feature', () => {

        const FEATURE = 'Feature.6b0c9dc4af1ef5ae44d841aa';
        const OTHER_FEATURE = 'Feature.6b0c9dc4d3194b5fe009945a';
        const MODES: ReadonlyArray<DeliveryMode | undefined> = [undefined, 'owner', 'dock'];

        /** Params as a migration file can hold them: any yml value under `feature`. */
        function paramsWith(feature: unknown): IMigrationOperationParams {
            const params: IMigrationOperationParams = { name: 'probe', bundle: 'safety' };
            return Object.assign(params, { feature });
        }

        /** The values an update takes, each with what it does without a delivery, for an owner and for a dock. */
        const TAKEN: Array<[string, IMigrationOperationParams, [KeyUpdate, KeyUpdate, KeyUpdate]]> = [
            ['a missing param', { name: 'probe', bundle: 'safety' }, ['skip', 'delete', 'skip']],
            ['undefined', paramsWith(undefined), ['skip', 'delete', 'skip']],
            ['null', paramsWith(null), ['delete', 'delete', 'skip']],
            ['""', paramsWith(''), ['delete', 'delete', 'skip']],
            ['a Feature hid', paramsWith(FEATURE), ['write', 'write', 'skip']],
        ];

        /** Values that name no feature and clear nothing. */
        const REFUSED: Array<[string, unknown, string]> = [
            ['a hid of another prefix', 'Bundle.6ae0c02263af6111bc32e306', 'feature "Bundle.6ae0c02263af6111bc32e306" is not the hid of a feature'],
            ['a name', 'tracking', 'feature "tracking" is not the hid of a feature'],
            ['a Feature hid in upper-case hex', 'Feature.6B0C9DC4AF1EF5AE44D841AA', 'feature "Feature.6B0C9DC4AF1EF5AE44D841AA" is not the hid of a feature'],
            ['a Feature hid with a space behind it', `${FEATURE} `, `feature "${FEATURE} " is not the hid of a feature`],
            ['a Feature hid that is too short', 'Feature.6b0c9dc4', 'feature "Feature.6b0c9dc4" is not the hid of a feature'],
            ['0', 0, 'feature 0 is not the hid of a feature'],
            ['false', false, 'feature false is not the hid of a feature'],
            ['true', true, 'feature true is not the hid of a feature'],
            ['[]', [], 'feature of type object is not the hid of a feature'],
            ['{}', {}, 'feature of type object is not the hid of a feature'],
            ['a list with a Feature hid', [FEATURE], 'feature of type object is not the hid of a feature'],
        ];

        it.each(TAKEN)('an update with %s skips, writes or deletes the key by who delivers', (_label, params, expected) => {
            expect(MODES.map((delivery) => featureKeyUpdateOf(params, delivery))).toEqual(expected);
        });

        it.each(REFUSED)('an update refuses %s, and a dock does not look at it', (_label, value, message) => {
            const params = paramsWith(value);
            expect(() => featureKeyUpdateOf(params)).toThrow(message);
            expect(() => featureKeyUpdateOf(params, 'owner')).toThrow(message);
            expect(featureKeyUpdateOf(params, 'dock')).toBe('skip');
        });

        it('the refusal says what the key holds', () => {
            expect(() => featureKeyUpdateOf(paramsWith('tracking'))).toThrow(
                'feature "tracking" is not the hid of a feature: it holds "Feature." and 24 lower-case hex digits, or null for a document of the core of its bundle',
            );
            // An upper-case hid holds 24 hex digits too, so the message names the case.
            expect(() => featureKeyUpdateOf(paramsWith('Feature.6B0C9DC4AF1EF5AE44D841AA'))).toThrow(
                'feature "Feature.6B0C9DC4AF1EF5AE44D841AA" is not the hid of a feature: it holds "Feature." and 24 lower-case hex digits, or null',
            );
        });

        it('reads the delivery only from its argument, never from the params', () => {
            // The writers hand over the mode they work in. A `delivery` in the params alone clears nothing.
            expect(featureKeyUpdateOf({ name: 'probe', delivery: 'owner' })).toBe('skip');
            expect(featureKeyUpdateOf({ name: 'probe', delivery: 'dock', feature: FEATURE })).toBe('write');
        });

        describe('change detection', () => {

            const CORE = { name: 'probe', label: 'Probe' };
            const OF_FEATURE = { name: 'probe', feature: FEATURE, label: 'Probe' };
            /** A yml with an empty `feature:` key, typed by hand. */
            const EMPTY_KEY = { name: 'probe', feature: null, label: 'Probe' };

            /** Whether the update would change the stored document: without a delivery, for an owner, for a dock. */
            function changes(stored: Readonly<Record<string, unknown>>, params: IMigrationOperationParams): Array<boolean> {
                return MODES.map((delivery) => featureKeyChanges(stored, params, delivery));
            }

            it.each<[string, IMigrationOperationParams, [boolean, boolean, boolean]]>([
                ['a missing param', { name: 'probe' }, [false, false, false]],
                ['null', paramsWith(null), [false, false, false]],
                ['""', paramsWith(''), [false, false, false]],
                ['a Feature hid', paramsWith(FEATURE), [true, true, false]],
            ])('over a document of the core, %s', (_label, params, expected) => {
                expect(changes(CORE, params)).toEqual(expected);
            });

            it.each<[string, IMigrationOperationParams, [boolean, boolean, boolean]]>([
                // Only the owner says "core" by sending nothing.
                ['a missing param', { name: 'probe' }, [false, true, false]],
                ['null', paramsWith(null), [true, true, false]],
                ['""', paramsWith(''), [true, true, false]],
                ['the same Feature hid', paramsWith(FEATURE), [false, false, false]],
                ['another Feature hid', paramsWith(OTHER_FEATURE), [true, true, false]],
            ])('over a document of a feature, %s', (_label, params, expected) => {
                expect(changes(OF_FEATURE, params)).toEqual(expected);
            });

            it.each<[string, IMigrationOperationParams, [boolean, boolean, boolean]]>([
                ['a missing param', { name: 'probe' }, [false, true, false]],
                ['null', paramsWith(null), [true, true, false]],
                ['a Feature hid', paramsWith(FEATURE), [true, true, false]],
            ])('over a document with an empty key, %s: a delete takes the key out', (_label, params, expected) => {
                expect(changes(EMPTY_KEY, params)).toEqual(expected);
            });

            it.each(REFUSED)('%s counts as a change, so the ensure runs and says what is wrong, but not for a dock', (_label, value) => {
                expect(changes(CORE, paramsWith(value))).toEqual([true, true, false]);
                expect(changes(OF_FEATURE, paramsWith(value))).toEqual([true, true, false]);
            });

            it('leaves the stored document and the params as they are', () => {
                const stored = { ...OF_FEATURE };
                const params = paramsWith(null);
                featureKeyChanges(stored, params, 'owner');
                expect(stored).toEqual(OF_FEATURE);
                expect(params).toEqual({ name: 'probe', bundle: 'safety', feature: null });
            });
        });

        describe('applied to a stored document', () => {

            /** The stored document after the update: without a delivery, for an owner, for a dock. */
            function applied(stored: Readonly<Record<string, unknown>>, params: IMigrationOperationParams): Array<Record<string, unknown>> {
                return MODES.map((delivery) => {
                    const data = { ...stored };
                    applyFeatureKey(data, params, delivery);
                    return data;
                });
            }

            const CORE = { name: 'probe', label: 'Probe' };
            const OF_FEATURE = { name: 'probe', feature: FEATURE, label: 'Probe' };

            it('a Feature hid is written, but not by a dock', () => {
                expect(applied(CORE, paramsWith(OTHER_FEATURE))).toEqual([{ ...CORE, feature: OTHER_FEATURE }, { ...CORE, feature: OTHER_FEATURE }, CORE]);
                expect(applied(OF_FEATURE, paramsWith(OTHER_FEATURE))).toEqual([{ ...CORE, feature: OTHER_FEATURE }, { ...CORE, feature: OTHER_FEATURE }, OF_FEATURE]);
            });

            it.each<[string, unknown]>([['null', null], ['""', '']])('%s takes the key out, but not for a dock', (_label, value) => {
                expect(applied(OF_FEATURE, paramsWith(value))).toEqual([CORE, CORE, OF_FEATURE]);
                expect(applied(CORE, paramsWith(value))).toEqual([CORE, CORE, CORE]);
                expect(applied(OF_FEATURE, paramsWith(value)).map((data) => 'feature' in data)).toEqual([false, false, true]);
            });

            it('a missing param leaves the key, and only the owner takes it out', () => {
                expect(applied(OF_FEATURE, { name: 'probe' })).toEqual([OF_FEATURE, CORE, OF_FEATURE]);
            });

            it('a written key keeps its place, and a new one is appended', () => {
                const [written] = applied(OF_FEATURE, paramsWith(OTHER_FEATURE));
                expect(Object.keys(written)).toEqual(['name', 'feature', 'label']);
                const [appended] = applied(CORE, paramsWith(FEATURE));
                expect(Object.keys(appended)).toEqual(['name', 'label', 'feature']);
            });

            it.each(REFUSED)('%s is refused and the document stays as it is, and a dock does not look at it', (_label, value, message) => {
                const data = { ...OF_FEATURE };
                expect(() => applyFeatureKey(data, paramsWith(value))).toThrow(message);
                expect(() => applyFeatureKey(data, paramsWith(value), 'owner')).toThrow(message);
                applyFeatureKey(data, paramsWith(value), 'dock');
                expect(data).toEqual(OF_FEATURE);
            });

            it('leaves the params as they are', () => {
                const params = paramsWith(FEATURE);
                applyFeatureKey({ ...CORE }, params, 'owner');
                expect(params).toEqual({ name: 'probe', bundle: 'safety', feature: FEATURE });
            });
        });

        describe('on a create', () => {

            it('a Feature hid is the feature of the new document', () => {
                expect(MODES.map((delivery) => featureOfNew(paramsWith(FEATURE), delivery))).toEqual([FEATURE, FEATURE, undefined]);
            });

            it.each<[string, IMigrationOperationParams]>([
                ['a missing param', { name: 'probe' }], ['undefined', paramsWith(undefined)], ['null', paramsWith(null)], ['""', paramsWith('')],
            ])('%s means a document of the core', (_label, params) => {
                expect(MODES.map((delivery) => featureOfNew(params, delivery))).toEqual([undefined, undefined, undefined]);
            });

            it.each(REFUSED)('%s is refused, and a dock does not look at it', (_label, value, message) => {
                expect(() => featureOfNew(paramsWith(value))).toThrow(message);
                expect(() => featureOfNew(paramsWith(value), 'owner')).toThrow(message);
                expect(featureOfNew(paramsWith(value), 'dock')).toBeUndefined();
            });
        });

        describe('in the params of a delivery', () => {

            const RULES: ReadonlyArray<IConfigKeyRule> = [{ key: 'description' }, { key: 'actions', merge: 'refList' }];
            const STORED = { name: 'probe', label: 'Stored', feature: OTHER_FEATURE, actions: ['Menu.6ae0c0360d9019a408145560'] };

            it('a dock drops the key, next to the label and every other key of its own', () => {
                const params: IMigrationOperationParams = { name: 'probe', bundle: 'safety', label: 'Docked', description: 'Docked', feature: FEATURE, delivery: 'dock' };
                const sent = deliveredParams(RULES, STORED, params, 'dock');
                expect(sent).toEqual({ name: 'probe', bundle: 'safety', delivery: 'dock' });
                expect('feature' in sent).toBe(false);
                // The params of the operation stay as they were sent.
                expect(params.feature).toBe(FEATURE);
            });

            it('a dock drops a cleared key too', () => {
                expect('feature' in deliveredParams(RULES, STORED, { name: 'probe', feature: null, delivery: 'dock' }, 'dock')).toBe(false);
            });

            it('an owner keeps the key as sent', () => {
                const params: IMigrationOperationParams = { name: 'probe', bundle: 'safety', label: 'Owned', feature: FEATURE, delivery: 'owner' };
                expect(deliveredParams(RULES, STORED, params, 'owner')).toEqual(params);
                expect(deliveredParams(RULES, STORED, { name: 'probe', feature: null, delivery: 'owner' }, 'owner').feature).toBeNull();
            });

            it('an owner that sends no key gets none added: the update reads the missing param as core', () => {
                const sent = deliveredParams(RULES, STORED, { name: 'probe', delivery: 'owner' }, 'owner');
                expect('feature' in sent).toBe(false);
                expect(featureKeyUpdateOf(sent, 'owner')).toBe('delete');
            });
        });
    });
});
