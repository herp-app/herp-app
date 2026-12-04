import type { IConfigTypeInfo } from 'herp-types';
import { carriesFeatureKey, configTypeInfo, defineConfigType, type IConfigOperationHooks, type IConfigTypeDefinition, type IMigrationPersistence } from './defineConfigType.js';
import type { LifecycleSlot } from './lifecycle.js';

/**
 * @file `defineConfigType`: a descriptor is completed from its herp-types row (type, prefix,
 * linkable, capture — never repeated), gets its defaults (resolverNoun = type, cache off for dao
 * types) and is refused when it states something the generic code cannot serve — a lifecycle slot
 * other than the one named after its type included, a row of capture "special" (bundle,
 * entity, field) without all three operation hooks, and no schema on a type that is no prefix family.
 * The key `feature` is written by every writer alike: it is refused as a key rule and as a write
 * identifier, and a migration type carries it unless its persistence says `featureKey: false`.
 */

const schema = async () => (await import('../timelines/TimelineSchema.js')).default;
const runtime = async () => ({ getById: () => undefined });
const ensure = async () => undefined;
const remove = async () => undefined;
const changeKind = async () => 'unchanged' as const;
const HOOKS = { ensure, remove, changeKind };

const PERSISTENCE: IMigrationPersistence = {
    kind: 'migration', identity: ['name'], writeIdentifiers: ['name', 'type'],
    keys: [{ key: 'description' }, { key: 'deleted', onCreate: 'omit', param: false }],
    remove: 'soft', changeKind: 'keys',
};

function timeline(overrides: Partial<IConfigTypeDefinition> = {}): IConfigTypeDefinition {
    return {
        info: configTypeInfo('timeline'), noun: 'timeline', nounCapitalized: 'Timeline',
        schema, runtime, lifecycle: { slot: 'timeline' }, persistence: PERSISTENCE, ...overrides,
    };
}

function withPersistence(persistence: Partial<IMigrationPersistence>): IConfigTypeDefinition {
    return timeline({ persistence: { ...PERSISTENCE, ...persistence } });
}

/** A type a capture emits by a step of its own, as its row states it, with `hooks`. */
function special(type: 'bundle' | 'entity' | 'field', hooks?: IConfigOperationHooks): IConfigTypeDefinition {
    return timeline({ info: configTypeInfo(type), lifecycle: { slot: type }, persistence: { ...PERSISTENCE, hooks } });
}

describe('defineConfigType', () => {

    it('completes the descriptor from its herp-types row', () => {
        const descriptor = defineConfigType(timeline());
        expect(descriptor).toMatchObject({ type: 'timeline', prefix: 'Timeline', linkable: 'server', capture: { order: 120 }, resolverNoun: 'timeline', cache: true });
        expect(Object.isFrozen(descriptor)).toBe(true);
        expect(defineConfigType(timeline({ resolverNoun: 'feed', cache: false }))).toMatchObject({ resolverNoun: 'feed', cache: false });
    });

    it('knows only the configuration types of the table', () => {
        expect(configTypeInfo('assetType').prefix).toBe('AssetType');
        expect(() => configTypeInfo('nothing' as 'timeline')).toThrow('"nothing" is no configuration type');
    });

    it('turns the cache off for a dao type and takes its folder from the row', () => {
        const descriptor = defineConfigType(timeline({ info: configTypeInfo('app'), persistence: { kind: 'dao', read: 'substituted' }, lifecycle: { slot: 'app' } }));
        expect(descriptor).toMatchObject({ type: 'app', linkable: true, capture: 'never', cache: false });
    });

    it('accepts an owner that no descriptor registers yet', () => {
        expect(defineConfigType(timeline({ lifecycle: { owner: 'app' } })).lifecycle).toEqual({ owner: 'app' });
    });

    it.each<[string, IConfigTypeDefinition, string]>([
        ['a type that is not the lower camel case of its prefix', timeline({ info: { ...configTypeInfo('timeline'), prefix: 'Feed' } }), 'lower camel case of its prefix "Feed"'],
        ['a type without a schema that is no prefix family', timeline({ schema: undefined }), 'only a prefix family may have no schema of its own'],
        ['a migration flag the persistence contradicts', timeline({ persistence: { kind: 'none' } }), 'the row says migration true, the persistence is "none"'],
        ['a migration type filed in a root folder', timeline({ info: { ...configTypeInfo('timeline'), folder: { root: 'system' } } as IConfigTypeInfo }), 'names a root folder'],
        ['a dao type filed below a bundle', timeline({ info: { ...configTypeInfo('timeline'), migration: false }, persistence: { kind: 'dao', read: 'raw' } }), 'names a bundle folder'],
        ['an empty identity', withPersistence({ identity: [] }), 'must not be empty'],
        ['an identity by language without hooks', withPersistence({ identity: ['language'] }), 'another identity needs all three hooks'],
        ['any row of capture "special" without hooks', timeline({ info: { ...configTypeInfo('timeline'), capture: 'special' } }), 'capture "special" needs all three hooks'],
        ['a key every writer handles itself', withPersistence({ keys: [{ key: 'label' }] }), '"label" is written by every writer alike'],
        ['a key rule of the feature a document belongs to', withPersistence({ keys: [{ key: 'feature' }] }), '"feature" is written by every writer alike and is no key rule'],
        ['a key rule of it on a type that opts out', withPersistence({ featureKey: false, keys: [{ key: 'feature' }] }), '"feature" is written by every writer alike and is no key rule'],
        ['the feature as a write identifier', withPersistence({ writeIdentifiers: ['feature', 'name', 'type'] }), '"feature" is no write identifier: a writer changes the key, so no document is written back by it'],
        ['a key listed twice', withPersistence({ keys: [{ key: 'a' }, { key: 'a' }] }), 'key "a" is listed twice'],
        ['a createDefault with an onCreate rule', withPersistence({ keys: [{ key: 'a', createDefault: () => 0, onCreate: 'defined' }] }), 'both a createDefault and an onCreate rule'],
        ['a createOrder with an unknown key', withPersistence({ createOrder: ['description', 'nothing'] }), 'createOrder must list known keys'],
        ['a createOrder missing a written key', withPersistence({ keys: [{ key: 'a' }, { key: 'b' }], createOrder: ['a'] }), 'createOrder leaves out b'],
        ['changeKindKeys naming an unknown key', withPersistence({ changeKindKeys: ['label', 'nothing'] }), 'changeKindKeys names unknown keys: nothing'],
        ['the lifecycle slot of another type', timeline({ lifecycle: { slot: 'workflow' } }), 'in the lifecycle slot named after it, not in "workflow"'],
        ['the content schemas\' slot', timeline({ lifecycle: { slot: 'contentSchemas' } }), 'not in "contentSchemas"'],
        ['a slot LIFECYCLE_SLOTS does not hold', timeline({ info: { ...configTypeInfo('timeline'), type: 'gizmo', prefix: 'Gizmo' }, lifecycle: { slot: 'gizmo' as LifecycleSlot } }), 'not in "gizmo"'],
    ])('refuses %s', (_title, definition, message) => {
        expect(() => defineConfigType(definition)).toThrow(message);
    });

    describe('the key feature', () => {

        it('is carried by a migration type that says nothing', () => {
            expect(carriesFeatureKey(defineConfigType(timeline()))).toBe(true);
        });

        it('is not carried by a migration type that opts out', () => {
            const descriptor = defineConfigType(withPersistence({ featureKey: false }));
            expect(descriptor.persistence).toMatchObject({ kind: 'migration', featureKey: false });
            expect(carriesFeatureKey(descriptor)).toBe(false);
        });

        it('is not carried by a type no migration writes', () => {
            expect(carriesFeatureKey(defineConfigType(timeline({ info: configTypeInfo('app'), persistence: { kind: 'dao', read: 'substituted' }, lifecycle: { slot: 'app' } })))).toBe(false);
            expect(carriesFeatureKey(defineConfigType(timeline({ info: configTypeInfo('list'), persistence: { kind: 'none' }, lifecycle: { slot: 'list' } })))).toBe(false);
        });
    });

    it('lets a prefix family leave out its schema, and state one', () => {
        const schemaLess = defineConfigType({ ...special('field', HOOKS), prefixFamily: true, schema: undefined });
        expect(schemaLess).toMatchObject({ type: 'field', prefix: 'Field', prefixFamily: true });
        expect(schemaLess.schema).toBeUndefined();
        expect(defineConfigType({ ...special('field', HOOKS), prefixFamily: true }).schema).toBe(schema);
    });

    it('lets a createOrder leave out what a create never writes', () => {
        expect(() => defineConfigType(withPersistence({ keys: [{ key: 'a' }, { key: 'w', createDefault: () => 0 }, { key: 'deleted', onCreate: 'omit' }], createOrder: ['a'] }))).not.toThrow();
    });

    it('lets an identity by language through with all three hooks', () => {
        expect(() => defineConfigType(withPersistence({ identity: ['language'], hooks: HOOKS }))).not.toThrow();
    });

    describe.each(['bundle', 'entity', 'field'] as const)('the %s row, of capture "special"', (type) => {

        it.each<[string, IConfigOperationHooks | undefined]>([
            ['no hooks', undefined],
            ['no ensure hook', { remove, changeKind }],
            ['no remove hook', { ensure, changeKind }],
            ['no changeKind hook', { ensure, remove }],
        ])('is refused with %s', (_title, hooks) => {
            expect(() => defineConfigType(special(type, hooks))).toThrow(`defineConfigType("${type}"): capture "special" needs all three hooks`);
        });

        it('is accepted with all three hooks', () => {
            expect(defineConfigType(special(type, HOOKS))).toMatchObject({ type, capture: 'special' });
        });
    });
});
