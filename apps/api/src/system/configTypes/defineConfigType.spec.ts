import type { IConfigTypeInfo } from 'herp-types';
import { configTypeInfo, defineConfigType, type IConfigTypeDefinition, type IMigrationPersistence } from './defineConfigType.js';
import type { LifecycleSlot } from './lifecycle.js';

/**
 * @file `defineConfigType`: a descriptor is completed from its herp-types row (type, prefix,
 * linkable, capture — never repeated), gets its defaults (resolverNoun = type, cache off for dao
 * types) and is refused when it states something the generic code cannot serve — a lifecycle slot
 * other than the one named after its type included (B2d).
 */

const schema = async () => (await import('../timelines/TimelineSchema.js')).default;
const runtime = async () => ({ getById: () => undefined });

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

    it('accepts an owner that no descriptor registers yet (C17)', () => {
        expect(defineConfigType(timeline({ lifecycle: { owner: 'app' } })).lifecycle).toEqual({ owner: 'app' });
    });

    it.each<[string, IConfigTypeDefinition, string]>([
        ['a type that is not the lower camel case of its prefix', timeline({ info: { ...configTypeInfo('timeline'), prefix: 'Feed' } }), 'lower camel case of its prefix "Feed"'],
        ['a migration flag the persistence contradicts', timeline({ persistence: { kind: 'none' } }), 'the row says migration true, the persistence is "none"'],
        ['a migration type filed in a root folder', timeline({ info: { ...configTypeInfo('timeline'), folder: { root: 'system' } } as IConfigTypeInfo }), 'names a root folder'],
        ['a dao type filed below a bundle', timeline({ info: { ...configTypeInfo('timeline'), migration: false }, persistence: { kind: 'dao', read: 'raw' } }), 'names a bundle folder'],
        ['an empty identity', withPersistence({ identity: [] }), 'must not be empty'],
        ['an identity by language without hooks', withPersistence({ identity: ['language'] }), 'another identity needs all three hooks'],
        ['a key every writer handles itself', withPersistence({ keys: [{ key: 'label' }] }), '"label" is written by every writer alike'],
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

    it('lets a createOrder leave out what a create never writes', () => {
        expect(() => defineConfigType(withPersistence({ keys: [{ key: 'a' }, { key: 'w', createDefault: () => 0 }, { key: 'deleted', onCreate: 'omit' }], createOrder: ['a'] }))).not.toThrow();
    });

    it('lets an identity by language through with all three hooks', () => {
        const hooks = { ensure: async () => undefined, remove: async () => undefined, changeKind: async () => 'unchanged' as const };
        expect(() => defineConfigType(withPersistence({ identity: ['language'], hooks }))).not.toThrow();
    });
});
