import * as Fs from 'fs';
import * as Path from 'path';
import type { IConfigTypeInfo, IMigrationOperationParams } from 'herp-types';
import FileAdapter from '../../adapters/FileAdapter.js';
import type BaseCollection from '../fields/BaseCollection.js';
import type { IValues } from '../fields/BaseCollection.js';
import type { ConfigOperationContext } from '../migrations/configOperations/types.js';
import TimelineSchema from '../timelines/TimelineSchema.js';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_FILE, FIXTURE_BUNDLE_HID, FIXTURE_BUNDLE_PATH, fixtureHid } from '../../../test/configTree/configTree.js';
import { tempBase, writeTree } from '../../../test/configTypes/tempConfigTree.js';
import { timelineConfigType } from '../timelines/timeline.configType.js';
import { workflowConfigType } from '../workflows/workflow.configType.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { changeKindOf, ensureConfig } from './configTypeOperations.js';
import { configTypeInfo, defineConfigType, type IConfigTypeDescriptor, type IMigrationPersistence } from './defineConfigType.js';
import { counterConfigType as counter } from '../counters/counter.configType.js';
import type { IConfigKeyRule } from './keyRules.js';

/**
 * @file The descriptor model states the config types that need more than the defaults, each without
 * a special case in the generic code. Timeline uses its production descriptor: linkable `'server'`,
 * cache off, and the four counts with `onCreate` and `keepEmpty` `'nullOrEmptyString'`, so a create
 * never writes a cleared count. Counter is a migration type (ensureCounter, captured after
 * workflow), also with its production descriptor. AppInstance and AppSettings are `dao` types
 * (linkable `'server'`, cache off, never captured). Their descriptors are probes, registered only in
 * this spec.
 */

const BUNDLE = { [FIXTURE_BUNDLE_PATH]: FIXTURE_BUNDLE_FILE };
const COUNTER_HID = 'Counter.6ae1a6c7a71900d2fca39ff1';
const APP_INSTANCE_HID = 'AppInstance.6ae1a6c8b8bce4f77d148ac1';
const APP_SETTINGS_HID = 'AppSettings.6ae1a6c812f9c30472846762';

const PAGINATION_KEYS: ReadonlyArray<IConfigKeyRule> = ['pageSize', 'collapseThreshold', 'collapseVisibleBefore', 'collapseVisibleAfter']
    .map((key) => ({ key, onCreate: 'nullOrEmptyString', keepEmpty: 'nullOrEmptyString' } as const));

/** The persistence of Timeline's production descriptor. That descriptor is linkable 'server', uncached and holds the counts after `description`. */
const timelinePersistence = timelineConfigType.persistence as IMigrationPersistence;

function daoType(info: IConfigTypeInfo, read: 'raw' | 'substituted', getById: (hid: string) => BaseCollection | undefined): IConfigTypeDescriptor {
    return defineConfigType({
        info, noun: info.type, nounCapitalized: info.prefix,
        schema: async () => TimelineSchema,
        runtime: async () => ({ getById }),
        // Loaded with the app records, as the production AppInstance and AppSettings are.
        lifecycle: { owner: 'app' },
        persistence: { kind: 'dao', read },
    });
}

async function read(root: string, relativePath: string): Promise<string> {
    return Fs.promises.readFile(Path.join(root, relativePath), 'utf-8');
}

describe('the descriptor model states Timeline, Counter, AppInstance and AppSettings without special cases', () => {
    const registry = ConfigTypeRegistry.getInstance();
    let root: string;
    let ctx: ConfigOperationContext;

    beforeEach(async () => {
        root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-descriptor-kinds-'));
        await writeTree(root, BUNDLE);
        ctx = { configurationsPath: root, fileAdapter: FileAdapter.getInstance() };
    });

    afterEach(async () => {
        registry.resetForTests();
        await Fs.promises.rm(root, { recursive: true, force: true });
    });

    describe('Timeline: resolvable by server code only, with its counts', () => {
        const file = `${FIXTURE_BUNDLE}/timelines/feed.timeline.yml`;
        const identity = { name: 'feed', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID, _hid: fixtureHid('Timeline', 'timeline') };

        it('states the counts after the description, written but a cleared value on create, deleted when cleared on update', () => {
            expect(timelinePersistence.keys.map((rule) => rule.key)).toEqual([
                'description', 'pageSize', 'collapseThreshold', 'collapseVisibleBefore', 'collapseVisibleAfter', 'target', 'sources', 'actions', 'deleted',
            ]);
            expect(timelinePersistence.keys.filter((rule) => PAGINATION_KEYS.some((count) => count.key === rule.key))).toEqual(PAGINATION_KEYS);
        });

        it('is resolvable by server code only and never cached', async () => {
            const document = { _hid: identity._hid } as unknown as BaseCollection;
            registry.resetForTests([defineConfigType({ ...timelineConfigType, runtime: async () => ({ getById: () => document }) })]);
            expect(timelineConfigType).toMatchObject({ linkable: 'server', cache: false, capture: { order: 120 } });
            expect(registry.byPrefix(identity._hid)?.linkable).toBe('server');
            expect(registry.byPrefix(identity._hid)?.cache).toBe(false);
            // The registry looks the document up. Refusing it to a client is the Resolver's job.
            expect(await registry.resolve(identity._hid)).toBe(document);
        });

        it('a create writes 0 but never a cleared value, an update deletes a cleared key and keeps 0', async () => {
            await ensureConfig(ctx, timelineConfigType, {
                ...identity, label: 'Feed', pageSize: 20, collapseThreshold: null, collapseVisibleBefore: 0, collapseVisibleAfter: '',
            } as IMigrationOperationParams);
            expect(await read(root, file)).toBe([
                `_hid: ${identity._hid}`, 'type: timeline', `bundle: ${FIXTURE_BUNDLE_HID}`, 'name: feed', 'label: Feed',
                'pageSize: 20', 'collapseVisibleBefore: 0', '',
            ].join('\n'));

            const update = { ...identity, pageSize: '', collapseVisibleBefore: null, collapseThreshold: 0, collapseVisibleAfter: null } as IMigrationOperationParams;
            expect(await changeKindOf(ctx, timelineConfigType, update)).toBe('update');
            await ensureConfig(ctx, timelineConfigType, update);
            expect(await read(root, file)).toBe([
                `_hid: ${identity._hid}`, 'type: timeline', `bundle: ${FIXTURE_BUNDLE_HID}`, 'name: feed', 'label: Feed',
                'collapseThreshold: 0', '',
            ].join('\n'));
            // A cleared value and an absent key are the same: no no-op migration on the next save.
            expect(await changeKindOf(ctx, timelineConfigType, update)).toBe('unchanged');
        });

        it('the designer params carry the counts', () => {
            registry.resetForTests([timelineConfigType]);
            const values = { _hid: identity._hid, bundle: FIXTURE_BUNDLE_HID, name: 'feed', label: 'Feed', pageSize: 50, collapseThreshold: 4, deleted: true } as unknown as IValues;
            expect(registry.toParams('timeline', values, FIXTURE_BUNDLE)).toEqual({
                _hid: identity._hid, name: 'feed', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID, label: 'Feed',
                description: undefined, target: undefined, sources: undefined, actions: undefined,
                pageSize: 50, collapseThreshold: 4, collapseVisibleBefore: undefined, collapseVisibleAfter: undefined,
            });
        });
    });

    // Counter is a migration type, captured right after workflow (order 135, workflow has 130), with
    // its production descriptor (counter.configType.ts). Period, start and kind leave a cleared value
    // out of a create and delete it on an update. So a create never writes a cleared start as null.
    describe('Counter as a migration type', () => {
        const identity = { name: 'orderNumber', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID };

        it('claims ensureCounter / removeCounter and is captured right after workflow', () => {
            registry.resetForTests([counter, workflowConfigType, timelineConfigType]);
            expect(registry.operationFor('ensureCounter')).toEqual({ descriptor: counter, verb: 'ensure' });
            expect(registry.operationFor('removeCounter')).toEqual({ descriptor: counter, verb: 'remove' });
            expect(registry.captureEntries().map((entry) => entry.action)).toEqual(['ensureTimeline', 'ensureWorkflow', 'ensureCounter']);
            expect(counter).toMatchObject({ linkable: false, cache: true });
        });

        it('creates <bundle>/counters/<name>.counter.yml and updates a hand-written one in its key order (comments go, as accepted)', async () => {
            await ensureConfig(ctx, counter, { ...identity, _hid: COUNTER_HID, label: 'Order number', period: 'week', start: 1 } as IMigrationOperationParams);
            const created = `${FIXTURE_BUNDLE}/counters/orderNumber.counter.yml`;
            expect(await read(root, created)).toBe([
                `_hid: ${COUNTER_HID}`, 'type: counter', `bundle: ${FIXTURE_BUNDLE_HID}`, 'name: orderNumber', 'label: Order number',
                'period: week', 'start: 1', '',
            ].join('\n'));

            await Fs.promises.writeFile(Path.join(root, created), [
                'type: counter', `_hid: ${COUNTER_HID}`, `bundle: ${FIXTURE_BUNDLE_HID}`, 'name: orderNumber', 'label: Order number',
                '# Starts again at 1 every ISO week.', 'period: week', '',
            ].join('\n'));
            await ensureConfig(ctx, counter, { ...identity, period: 'month', kind: 'serial' } as IMigrationOperationParams);
            expect(await read(root, created)).toBe([
                'type: counter', `_hid: ${COUNTER_HID}`, `bundle: ${FIXTURE_BUNDLE_HID}`, 'name: orderNumber', 'label: Order number',
                'period: month', 'kind: serial', '',
            ].join('\n'));
            expect(await changeKindOf(ctx, counter, { ...identity, period: 'month' } as IMigrationOperationParams)).toBe('unchanged');
        });
    });

    describe('AppInstance and AppSettings as dao types', () => {
        const instance = { _hid: APP_INSTANCE_HID } as unknown as BaseCollection;
        const settings = { _hid: APP_SETTINGS_HID } as unknown as BaseCollection;
        const appInstance = daoType({ ...configTypeInfo('appInstance'), linkable: 'server', capture: 'never' }, 'substituted', (hid) => (hid === APP_INSTANCE_HID ? instance : undefined));
        const appSettings = daoType(configTypeInfo('appSettings'), 'raw', (hid) => (hid === APP_SETTINGS_HID ? settings : undefined));

        it('are linkable by server code only, uncached, never captured and claim no migration action', async () => {
            registry.resetForTests([appInstance, appSettings]);
            expect(appInstance).toMatchObject({ type: 'appInstance', linkable: 'server', cache: false, capture: 'never' });
            expect(appSettings).toMatchObject({ type: 'appSettings', linkable: 'server', cache: false, capture: 'never' });
            expect(registry.byPrefix(APP_INSTANCE_HID)?.cache).toBe(false);
            expect(registry.byPrefix(APP_SETTINGS_HID)?.cache).toBe(false);
            expect(await registry.resolve(APP_INSTANCE_HID)).toBe(instance);
            expect(await registry.resolve(APP_SETTINGS_HID)).toBe(settings);
            expect([...registry.notCapturedTypes()].sort()).toEqual(['appInstance', 'appSettings']);
            expect(registry.captureEntries()).toEqual([]);
            for (const action of ['ensureAppInstance', 'removeAppInstance', 'ensureAppSettings', 'removeAppSettings']) {
                expect(registry.operationFor(action)).toBeUndefined();
            }
            expect(registry.nameParamOf('appSettings')).toBeUndefined();
        });

        it('hand their owning service the store of the row\'s folder, substituted or raw', () => {
            registry.resetForTests([appInstance, appSettings]);
            expect(registry.store('appInstance')).toMatchObject({ directory: 'system/apps', read: 'substituted' });
            expect(registry.store('appSettings')).toMatchObject({ directory: 'system/apps', read: 'raw' });
        });
    });
});
