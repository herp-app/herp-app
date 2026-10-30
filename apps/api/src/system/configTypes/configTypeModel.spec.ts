import * as Fs from 'fs';
import * as Path from 'path';
import type { IConfigTypeInfo, IMigrationOperationParams } from 'herp-types';
import FileAdapter from '../../adapters/FileAdapter.js';
import type BaseCollection from '../fields/BaseCollection.js';
import type { IValues } from '../fields/BaseCollection.js';
import type { ConfigOperationContext } from '../migrations/configOperations/types.js';
import TimelineSchema from '../timelines/TimelineSchema.js';
import { SAFETY_BUNDLE, SAFETY_BUNDLE_FILE, SAFETY_BUNDLE_HID, SAFETY_BUNDLE_PATH, fixtureHid } from '../../../test/configSafetyNet/configTree.js';
import { tempBase, writeTree } from '../../../test/configTypes/twinTrees.js';
import { timelineDescriptor, workflowDescriptor } from '../../../test/configTypes/legacyDescriptors.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { changeKindOf, ensureConfig } from './configTypeOperations.js';
import { configTypeInfo, defineConfigType, type IConfigTypeDescriptor, type IMigrationPersistence } from './defineConfigType.js';
import type { IConfigKeyRule } from './keyRules.js';

/**
 * @file The descriptor model states the types the later Phase B packages register, each without a
 * special case in the generic code: Timeline as B3b / B3c made it — its production descriptor now
 * (linkable `'server'`, cache off, the four counts with `onCreate` and `keepEmpty`
 * `'nullOrEmptyString'`: the model had `onCreate: 'defined'`, which wrote a cleared count as null
 * on create) — Counter as a migration type (Q3 a: ensureCounter, captured after workflow) and
 * AppInstance / AppSettings as `dao` types (linkable `'server'`, cache off, never captured). Rows a
 * later package changes are stated here as that package will have them; those descriptors are
 * probes, registered only here.
 */

const BUNDLE = { [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE };
const COUNTER_HID = 'Counter.6ae1a6c7a71900d2fca39ff1';
const APP_INSTANCE_HID = 'AppInstance.6ae1a6c8b8bce4f77d148ac1';
const APP_SETTINGS_HID = 'AppSettings.6ae1a6c812f9c30472846762';

const PAGINATION_KEYS: ReadonlyArray<IConfigKeyRule> = ['pageSize', 'collapseThreshold', 'collapseVisibleBefore', 'collapseVisibleAfter']
    .map((key) => ({ key, onCreate: 'nullOrEmptyString', keepEmpty: 'nullOrEmptyString' } as const));

/** Timeline after B3b (linkable 'server', cache off) and B3c (the counts, after `description`): its production descriptor. */
const timelinePersistence = timelineDescriptor.persistence as IMigrationPersistence;

/** Counter as Q3 (a) makes it: a migration type, captured right after workflow (order 130). */
const counter = defineConfigType({
    info: { ...configTypeInfo('counter'), migration: true, capture: { order: 135 } },
    noun: 'counter', nounCapitalized: 'Counter',
    // No CounterSchema exists yet; the Q3 package adds one.
    schema: async () => TimelineSchema,
    runtime: async () => ({ getById: () => undefined }),
    lifecycle: { slot: 'counter' },
    persistence: {
        kind: 'migration', identity: ['name'], writeIdentifiers: ['name', 'type'],
        keys: [{ key: 'period' }, { key: 'start', onCreate: 'defined' }, { key: 'kind' }, { key: 'deleted', onCreate: 'omit', param: false }],
        remove: 'soft', changeKind: 'keys',
    },
});

function daoType(info: IConfigTypeInfo, read: 'raw' | 'substituted', getById: (hid: string) => BaseCollection | undefined): IConfigTypeDescriptor {
    return defineConfigType({
        info, noun: info.type, nounCapitalized: info.prefix,
        schema: async () => TimelineSchema,
        runtime: async () => ({ getById }),
        // Loaded by AppService. AppSettings takes a slot of its own once B8b adds its CONFIG_TYPES row
        // (LifecycleSlot is derived from the table), which needs no change of the model.
        lifecycle: { owner: 'app' },
        persistence: { kind: 'dao', read },
    });
}

/** AppSettings has no CONFIG_TYPES row in Phase B's core (C2): the row B8b adds, as it will read. */
const APP_SETTINGS_INFO: IConfigTypeInfo = {
    type: 'appSettings', prefix: 'AppSettings', folder: { root: 'system/apps' }, migration: false, linkable: 'server', capture: 'never', liveRefresh: [],
};

async function read(root: string, relativePath: string): Promise<string> {
    return Fs.promises.readFile(Path.join(root, relativePath), 'utf-8');
}

describe('the descriptor model states the types still to come without special cases', () => {
    const registry = ConfigTypeRegistry.getInstance();
    let root: string;
    let ctx: ConfigOperationContext;

    beforeEach(async () => {
        root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-config-model-'));
        await writeTree(root, BUNDLE);
        ctx = { configurationsPath: root, fileAdapter: FileAdapter.getInstance() };
    });

    afterEach(async () => {
        registry.resetForTests();
        await Fs.promises.rm(root, { recursive: true, force: true });
    });

    describe('Timeline after B3b and B3c', () => {
        const file = `${SAFETY_BUNDLE}/timelines/feed.timeline.yml`;
        const identity = { name: 'feed', bundle: SAFETY_BUNDLE, bundleHid: SAFETY_BUNDLE_HID, _hid: fixtureHid('Timeline', 'timeline') };

        it('states the counts after the description, written but a cleared value on create, deleted when cleared on update', () => {
            expect(timelinePersistence.keys.map((rule) => rule.key)).toEqual([
                'description', 'pageSize', 'collapseThreshold', 'collapseVisibleBefore', 'collapseVisibleAfter', 'target', 'sources', 'actions', 'deleted',
            ]);
            expect(timelinePersistence.keys.filter((rule) => PAGINATION_KEYS.some((count) => count.key === rule.key))).toEqual(PAGINATION_KEYS);
        });

        it('is resolvable by server code only and never cached', async () => {
            const document = { _hid: identity._hid } as unknown as BaseCollection;
            registry.resetForTests([defineConfigType({ ...timelineDescriptor, runtime: async () => ({ getById: () => document }) })]);
            expect(timelineDescriptor).toMatchObject({ linkable: 'server', cache: false, capture: { order: 120 } });
            expect(registry.linkableOf(identity._hid)).toBe('server');
            expect(registry.cacheOf(identity._hid)).toBe(false);
            // The registry looks the document up; refusing it to a client is the Resolver's gate (C6).
            expect(await registry.resolve(identity._hid)).toBe(document);
        });

        it('a create writes 0 but never a cleared value, an update deletes a cleared key and keeps 0', async () => {
            await ensureConfig(ctx, timelineDescriptor, {
                ...identity, label: 'Feed', pageSize: 20, collapseThreshold: null, collapseVisibleBefore: 0, collapseVisibleAfter: '',
            } as IMigrationOperationParams);
            expect(await read(root, file)).toBe([
                `_hid: ${identity._hid}`, 'type: timeline', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: feed', 'label: Feed',
                'pageSize: 20', 'collapseVisibleBefore: 0', '',
            ].join('\n'));

            const update = { ...identity, pageSize: '', collapseVisibleBefore: null, collapseThreshold: 0, collapseVisibleAfter: null } as IMigrationOperationParams;
            expect(await changeKindOf(ctx, timelineDescriptor, update)).toBe('update');
            await ensureConfig(ctx, timelineDescriptor, update);
            expect(await read(root, file)).toBe([
                `_hid: ${identity._hid}`, 'type: timeline', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: feed', 'label: Feed',
                'collapseThreshold: 0', '',
            ].join('\n'));
            // A cleared value and an absent key are the same: no no-op migration on the next save.
            expect(await changeKindOf(ctx, timelineDescriptor, update)).toBe('unchanged');
        });

        it('the designer params carry the counts', () => {
            registry.resetForTests([timelineDescriptor]);
            const values = { _hid: identity._hid, bundle: SAFETY_BUNDLE_HID, name: 'feed', label: 'Feed', pageSize: 50, collapseThreshold: 4, deleted: true } as unknown as IValues;
            expect(registry.toParams('timeline', values, SAFETY_BUNDLE)).toEqual({
                _hid: identity._hid, name: 'feed', bundle: SAFETY_BUNDLE, bundleHid: SAFETY_BUNDLE_HID, label: 'Feed',
                description: undefined, target: undefined, sources: undefined, actions: undefined,
                pageSize: 50, collapseThreshold: 4, collapseVisibleBefore: undefined, collapseVisibleAfter: undefined,
            });
        });
    });

    describe('Counter as a migration type (Q3 a)', () => {
        const identity = { name: 'orderNumber', bundle: SAFETY_BUNDLE, bundleHid: SAFETY_BUNDLE_HID };

        it('claims ensureCounter / removeCounter and is captured right after workflow', () => {
            registry.resetForTests([counter, workflowDescriptor, timelineDescriptor]);
            expect(registry.operationFor('ensureCounter')).toEqual({ descriptor: counter, verb: 'ensure' });
            expect(registry.operationFor('removeCounter')).toEqual({ descriptor: counter, verb: 'remove' });
            expect(registry.captureEntries().map((entry) => entry.action)).toEqual(['ensureTimeline', 'ensureWorkflow', 'ensureCounter']);
            expect(counter).toMatchObject({ linkable: false, cache: true });
        });

        it('creates <bundle>/counters/<name>.counter.yml and updates a hand-written one in its key order (comments go, as accepted)', async () => {
            await ensureConfig(ctx, counter, { ...identity, _hid: COUNTER_HID, label: 'Order number', period: 'week', start: 1 } as IMigrationOperationParams);
            const created = `${SAFETY_BUNDLE}/counters/orderNumber.counter.yml`;
            expect(await read(root, created)).toBe([
                `_hid: ${COUNTER_HID}`, 'type: counter', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: orderNumber', 'label: Order number',
                'period: week', 'start: 1', '',
            ].join('\n'));

            await Fs.promises.writeFile(Path.join(root, created), [
                'type: counter', `_hid: ${COUNTER_HID}`, `bundle: ${SAFETY_BUNDLE_HID}`, 'name: orderNumber', 'label: Order number',
                '# Starts again at 1 every ISO week.', 'period: week', '',
            ].join('\n'));
            await ensureConfig(ctx, counter, { ...identity, period: 'month', kind: 'serial' } as IMigrationOperationParams);
            expect(await read(root, created)).toBe([
                'type: counter', `_hid: ${COUNTER_HID}`, `bundle: ${SAFETY_BUNDLE_HID}`, 'name: orderNumber', 'label: Order number',
                'period: month', 'kind: serial', '',
            ].join('\n'));
            expect(await changeKindOf(ctx, counter, { ...identity, period: 'month' } as IMigrationOperationParams)).toBe('unchanged');
        });
    });

    describe('AppInstance and AppSettings as dao types', () => {
        const instance = { _hid: APP_INSTANCE_HID } as unknown as BaseCollection;
        const settings = { _hid: APP_SETTINGS_HID } as unknown as BaseCollection;
        const appInstance = daoType({ ...configTypeInfo('appInstance'), linkable: 'server', capture: 'never' }, 'substituted', (hid) => (hid === APP_INSTANCE_HID ? instance : undefined));
        const appSettings = daoType(APP_SETTINGS_INFO, 'raw', (hid) => (hid === APP_SETTINGS_HID ? settings : undefined));

        it('are linkable by server code only, uncached, never captured and claim no migration action', async () => {
            registry.resetForTests([appInstance, appSettings]);
            expect(appInstance).toMatchObject({ type: 'appInstance', linkable: 'server', cache: false, capture: 'never' });
            expect(appSettings).toMatchObject({ type: 'appSettings', linkable: 'server', cache: false, capture: 'never' });
            expect(registry.cacheOf(APP_INSTANCE_HID)).toBe(false);
            expect(registry.cacheOf(APP_SETTINGS_HID)).toBe(false);
            expect(await registry.resolve(APP_INSTANCE_HID)).toBe(instance);
            expect(await registry.resolve(APP_SETTINGS_HID)).toBe(settings);
            expect([...registry.notCapturedTypes()].sort()).toEqual(['appInstance', 'appSettings']);
            expect(registry.captureEntries()).toEqual([]);
            expect(registry.migrationActions().size).toBe(0);
            expect(registry.operationFor('ensureAppSettings')).toBeUndefined();
            expect(registry.nameParamOf('appSettings')).toBeUndefined();
        });

        it('hand their owning service the store of the row\'s folder, substituted or raw', () => {
            registry.resetForTests([appInstance, appSettings]);
            expect(registry.store('appInstance')).toMatchObject({ directory: 'system/apps', read: 'substituted' });
            expect(registry.store('appSettings')).toMatchObject({ directory: 'system/apps', read: 'raw' });
        });
    });
});
