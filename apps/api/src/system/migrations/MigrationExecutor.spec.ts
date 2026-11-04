import * as Fs from 'fs';
import * as Path from 'path';
import { jest } from '@jest/globals';
import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import MigrationExecutor from './MigrationExecutor.js';
import MigrationTracker from './MigrationTracker.js';
import type MigrationAdapter from './MigrationAdapter.js';
import type { MigrationOperationHandler } from './MigrationAdapter.js';
import ConfigMigrationAdapter from './ConfigMigrationAdapter.js';
import MongoMigrationAdapter from './MongoMigrationAdapter.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { configTypeInfo, defineConfigType } from '../configTypes/defineConfigType.js';
import type { ConfigChangeKind, IMigration, IMigrationOperationEvent, MigrationAction } from 'herp-types';
import { SAFETY_BUNDLE, SAFETY_BUNDLE_FILE, SAFETY_BUNDLE_HID, SAFETY_BUNDLE_PATH, fixtureHid } from '../../../test/configSafetyNet/configTree.js';
import { counterConfigType } from '../counters/counter.configType.js';
import { tempBase, writeTree } from '../../../test/configTypes/twinTrees.js';

/**
 * @file Tests of MigrationExecutor against an in-memory Mongo: every operation runs through each
 * adapter that supports it, in registration order; applied and failed migrations are tracked;
 * progress is reported per operation; classifyOperations says what operations would change. With a
 * probe descriptor in ConfigTypeRegistry, a registered type's actions go to an adapter's `run`
 * while everything else keeps the by-name dispatch and its "no implementation" error — and the
 * built-in counter, a type only the registry knows (Q3, BQ3), runs end to end through a real
 * ConfigMigrationAdapter. The built-in entity's remove runs through both real adapters: `run` on the
 * config adapter, the method named like it on the Mongo adapter, which has no `run`; each once, config
 * first, and a retry finds its end state reached. So do the built-in field's ensure and remove, and the
 * field instructions stay by name on both.
 */


function createMigration(overrides: Partial<IMigration> = {}): IMigration {
    return {
        _mid: 'Migration.testbundle.1',
        source: 'herp-core',
        sequence: 1,
        bundle: 'testbundle',
        label: 'Test migration',
        operations: [
            { action: 'ensureEntity', params: { name: 'test', bundle: 'testbundle' } },
        ],
        ...overrides,
    };
}


function createMockAdapter(name: string, supportedActions: MigrationAction[]): MigrationAdapter {
    const adapter: MigrationAdapter = {
        name,
        supports: (action: MigrationAction) => supportedActions.includes(action),
    };

    // Add mock implementations for all supported actions
    for (const action of supportedActions) {
        adapter[action] = jest.fn<MigrationOperationHandler>().mockResolvedValue(undefined);
    }

    return adapter;
}


describe('MigrationExecutor', () => {
    let mongoServer: MongoMemoryServer;
    let tracker: MigrationTracker;
    let executor: MigrationExecutor;

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
        tracker = new MigrationTracker();
        tracker.init();
    });

    beforeEach(() => {
        executor = new MigrationExecutor(tracker);
    });

    afterEach(async () => {
        const collections = Mongoose.connection.collections;
        for (const key in collections) {
            await collections[key].deleteMany({});
        }
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });


    describe('registerAdapter', () => {

        it('should register adapters', () => {
            const adapter = createMockAdapter('test', ['ensureEntity']);
            executor.registerAdapter(adapter);

            expect(executor.getAdapters()).toHaveLength(1);
            expect(executor.getAdapters()[0].name).toBe('test');
        });
    });


    describe('execute', () => {

        it('should execute a migration through all adapters', async () => {
            const configAdapter = createMockAdapter('config', ['ensureEntity']);
            const mongoAdapter = createMockAdapter('mongodb', ['ensureEntity']);
            executor.registerAdapter(configAdapter);
            executor.registerAdapter(mongoAdapter);

            const migration = createMigration();
            const count = await executor.execute([migration]);

            expect(count).toBe(1);
            expect((configAdapter.ensureEntity as jest.Mock)).toHaveBeenCalledWith(
                { name: 'test', bundle: 'testbundle' },
            );
            expect((mongoAdapter.ensureEntity as jest.Mock)).toHaveBeenCalledWith(
                { name: 'test', bundle: 'testbundle' },
            );
        });


        it('should skip adapters that dont support the action', async () => {
            const configAdapter = createMockAdapter('config', ['ensureEntity', 'addField']);
            const mongoAdapter = createMockAdapter('mongodb', ['addField']); // no ensureEntity support
            executor.registerAdapter(configAdapter);
            executor.registerAdapter(mongoAdapter);

            const migration = createMigration({
                operations: [
                    { action: 'ensureEntity', params: { name: 'test', bundle: 'testbundle' } },
                ],
            });
            await executor.execute([migration]);

            expect((configAdapter.ensureEntity as jest.Mock)).toHaveBeenCalled();
            expect(mongoAdapter.ensureEntity).toBeUndefined();
        });


        it('should execute adapters in registration order', async () => {
            const callOrder: string[] = [];

            const configAdapter = createMockAdapter('config', ['addField']);
            (configAdapter.addField as jest.Mock).mockImplementation(async () => {
                callOrder.push('config');
            });

            const mongoAdapter = createMockAdapter('mongodb', ['addField']);
            (mongoAdapter.addField as jest.Mock).mockImplementation(async () => {
                callOrder.push('mongodb');
            });

            executor.registerAdapter(configAdapter);
            executor.registerAdapter(mongoAdapter);

            const migration = createMigration({
                operations: [
                    { action: 'addField', params: { entity: 'test', name: 'field1', fieldType: 'string' } },
                ],
            });
            await executor.execute([migration]);

            expect(callOrder).toEqual(['config', 'mongodb']);
        });


        it('should execute multiple operations in order', async () => {
            const adapter = createMockAdapter('config', ['ensureEntity', 'addField']);
            executor.registerAdapter(adapter);

            const migration = createMigration({
                operations: [
                    { action: 'ensureEntity', params: { name: 'article', bundle: 'masterdata' } },
                    { action: 'addField', params: { entity: 'article', name: 'title', fieldType: 'string' } },
                ],
            });
            await executor.execute([migration]);

            expect((adapter.ensureEntity as jest.Mock)).toHaveBeenCalledWith(
                { name: 'article', bundle: 'masterdata' },
            );
            expect((adapter.addField as jest.Mock)).toHaveBeenCalledWith(
                { entity: 'article', name: 'title', fieldType: 'string' },
            );
        });


        it('should execute multiple migrations in order', async () => {
            const adapter = createMockAdapter('config', ['ensureEntity', 'addField']);
            executor.registerAdapter(adapter);

            const migrations = [
                createMigration({
                    _mid: 'Migration.test.1',
                    sequence: 1,
                    operations: [{ action: 'ensureEntity', params: { name: 'article' } }],
                }),
                createMigration({
                    _mid: 'Migration.test.2',
                    sequence: 2,
                    operations: [{ action: 'addField', params: { entity: 'article', name: 'title' } }],
                }),
            ];
            const count = await executor.execute(migrations);

            expect(count).toBe(2);
        });


        it('should mark migration as applied in tracker', async () => {
            const adapter = createMockAdapter('config', ['ensureEntity']);
            executor.registerAdapter(adapter);

            const migration = createMigration();
            await executor.execute([migration]);

            const isApplied = await tracker.isApplied(migration._mid);
            expect(isApplied).toBe(true);
        });


        it('should mark migration as failed and throw on adapter error', async () => {
            const adapter = createMockAdapter('config', ['ensureEntity']);
            (adapter.ensureEntity as jest.Mock<() => Promise<void>>).mockRejectedValue(new Error('DB connection lost'));
            executor.registerAdapter(adapter);

            const migration = createMigration();

            await expect(executor.execute([migration])).rejects.toThrow(/Migration.*failed.*DB connection lost/);

            // Should not be marked as applied
            const isApplied = await tracker.isApplied(migration._mid);
            expect(isApplied).toBe(false);
        });


        it('should stop execution on first failure', async () => {
            const adapter = createMockAdapter('config', ['ensureEntity', 'addField']);
            (adapter.ensureEntity as jest.Mock<() => Promise<void>>).mockRejectedValue(new Error('fail'));
            executor.registerAdapter(adapter);

            const migrations = [
                createMigration({
                    _mid: 'Migration.test.1',
                    sequence: 1,
                    operations: [{ action: 'ensureEntity', params: { name: 'test' } }],
                }),
                createMigration({
                    _mid: 'Migration.test.2',
                    sequence: 2,
                    operations: [{ action: 'addField', params: { entity: 'test', name: 'x' } }],
                }),
            ];

            await expect(executor.execute(migrations)).rejects.toThrow();

            // Second migration should not have been attempted
            expect((adapter.addField as jest.Mock)).not.toHaveBeenCalled();
        });


        it('should return 0 for empty migration list', async () => {
            const count = await executor.execute([]);
            expect(count).toBe(0);
        });
    });


    describe('progress reporting', () => {

        it('should report every applied operation with its position', async () => {
            executor.registerAdapter(createMockAdapter('config', ['ensureEntity', 'ensureField']));
            const events: Array<IMigrationOperationEvent> = [];

            await executor.execute([createMigration({
                operations: [
                    { action: 'ensureEntity', params: { name: 'parcel', bundle: 'testbundle' } },
                    { action: 'ensureField', params: { name: 'parcelWidth', bundle: 'testbundle' } },
                ],
            })], (event) => events.push(event));

            expect(events).toEqual([
                { index: 1, total: 2, action: 'ensureEntity', target: 'parcel', status: 'done' },
                { index: 2, total: 2, action: 'ensureField', target: 'parcelWidth', status: 'done' },
            ]);
        });


        it('should describe what an operation touches', async () => {
            executor.registerAdapter(createMockAdapter('config', ['ensureFieldInEntity']));
            const events: Array<IMigrationOperationEvent> = [];

            await executor.execute([createMigration({
                operations: [
                    { action: 'ensureFieldInEntity', params: { entity: 'parcel', field: 'Field__number.1', key: 'weight' } },
                ],
            })], (event) => events.push(event));

            expect(events[0].target).toBe('parcel · Field__number.1 · weight');
        });


        // Without this an observer would see the run stall rather than fail: the operation that
        // stopped the migration is exactly the one worth reporting.
        it('should report the failing operation before rethrowing', async () => {
            const adapter = createMockAdapter('config', ['ensureEntity', 'ensureFieldInEntity']);
            (adapter.ensureFieldInEntity as jest.Mock<() => Promise<void>>)
                .mockRejectedValue(new Error('Field not found'));
            executor.registerAdapter(adapter);

            const events: Array<IMigrationOperationEvent> = [];

            await expect(executor.execute([createMigration({
                operations: [
                    { action: 'ensureEntity', params: { name: 'parcel', bundle: 'testbundle' } },
                    { action: 'ensureFieldInEntity', params: { entity: 'parcel', key: 'deleted' } },
                    { action: 'ensureEntity', params: { name: 'never-reached', bundle: 'testbundle' } },
                ],
            })], (event) => events.push(event))).rejects.toThrow();

            expect(events).toHaveLength(2);
            expect(events[1]).toMatchObject({ index: 2, total: 3, status: 'failed' });
            expect(events[1].error).toContain('Field not found');
        });


        it('should run without an observer', async () => {
            executor.registerAdapter(createMockAdapter('config', ['ensureEntity']));
            await expect(executor.execute([createMigration()])).resolves.toBe(1);
        });
    });


    describe('classifyOperations', () => {

        const withChangeKind = (name: string, actions: MigrationAction[], kind: ConfigChangeKind): MigrationAdapter => {
            const adapter = createMockAdapter(name, actions);
            adapter.changeKind = async () => kind;
            return adapter;
        };

        const ENSURE_FIELD = [{ action: 'ensureField' as MigrationAction, params: { name: 'x', bundle: 'testbundle' } }];


        it('reports an operation nobody would run as unchanged', async () => {
            expect(await executor.classifyOperations(ENSURE_FIELD)).toEqual(['unchanged']);
        });


        it('lets a claimed change win', async () => {
            executor.registerAdapter(withChangeKind('config', ['ensureField'], 'create'));

            expect(await executor.classifyOperations(ENSURE_FIELD)).toEqual(['create']);
        });


        it('answers unchanged when every handler claims it', async () => {
            executor.registerAdapter(withChangeKind('config', ['ensureField'], 'unchanged'));
            executor.registerAdapter(withChangeKind('mongodb', ['ensureField'], 'unchanged'));

            expect(await executor.classifyOperations(ENSURE_FIELD)).toEqual(['unchanged']);
        });


        // The regression this guards: the config adapter answers 'unchanged' because the yml
        // already matches, while a second adapter without changeKind would still do data work.
        // Silence must never be outvoted into "nothing to do" — that skips the whole run.
        it('never lets an unchanged claim outvote an adapter that made none', async () => {
            executor.registerAdapter(withChangeKind('config', ['ensureField'], 'unchanged'));
            executor.registerAdapter(createMockAdapter('mongodb', ['ensureField']));

            expect(await executor.classifyOperations(ENSURE_FIELD)).toEqual(['unknown']);
        });


        it('treats handlers with no claims at all as unknown', async () => {
            executor.registerAdapter(createMockAdapter('mongodb', ['setDefault']));

            expect(await executor.classifyOperations([
                { action: 'setDefault', params: { name: 'x', bundle: 'testbundle' } },
            ])).toEqual(['unknown']);
        });
    });


    describe('registered config types (MigrationAdapter.run)', () => {
        const registry = ConfigTypeRegistry.getInstance();

        /** Stands in for a registered type: the timeline row, nothing of it loaded by the executor. */
        const probe = defineConfigType({
            info: configTypeInfo('timeline'),
            noun: 'timeline', nounCapitalized: 'Timeline',
            schema: async () => {
                throw new Error('the executor never loads a schema');
            },
            runtime: async () => ({ getById: () => undefined }),
            lifecycle: { slot: 'timeline' },
            persistence: {
                kind: 'migration', identity: ['name'], writeIdentifiers: ['name', 'type'], keys: [],
                remove: 'soft', changeKind: 'keys',
            },
        });

        type Run = NonNullable<MigrationAdapter['run']>;
        type RunAdapter = MigrationAdapter & { run: jest.Mock<Run> };

        /** An adapter with `run` that supports `supported` and has a method for each of `methods`. */
        function createRunAdapter(name: string, supported: MigrationAction[], methods: MigrationAction[] = supported): RunAdapter {
            const adapter = createMockAdapter(name, methods);
            return Object.assign(adapter, {
                supports: (action: MigrationAction) => supported.includes(action),
                run: jest.fn<Run>().mockResolvedValue(undefined),
            });
        }

        const TIMELINE = { name: 'feed', bundle: 'testbundle' };

        afterEach(() => {
            registry.resetForTests();
        });


        it('keeps the by-name dispatch while the registry is empty, also for an adapter with run', async () => {
            registry.resetForTests([]);
            const adapter = createRunAdapter('config', ['ensureTimeline', 'removeTimeline']);
            executor.registerAdapter(adapter);

            await executor.applyOperations([
                { action: 'ensureTimeline', params: TIMELINE },
                { action: 'removeTimeline', params: TIMELINE },
            ]);

            expect(adapter.run).not.toHaveBeenCalled();
            expect(adapter.ensureTimeline).toHaveBeenCalledWith({ ...TIMELINE, _sourcePath: undefined });
            expect(adapter.removeTimeline).toHaveBeenCalledWith({ ...TIMELINE, _sourcePath: undefined });
        });


        it('runs a registered type\'s actions through run and every other action by name', async () => {
            registry.resetForTests([probe]);
            const adapter = createRunAdapter('config', ['ensureTimeline', 'removeTimeline', 'ensureView', 'setDefault']);
            executor.registerAdapter(adapter);
            const sourcePath = '/configurations/testbundle/migrations/0001.migration.yml';

            await executor.applyOperations([
                { action: 'ensureTimeline', params: TIMELINE },
                { action: 'ensureView', params: { name: 'parcels', bundle: 'testbundle' } },
                { action: 'removeTimeline', params: TIMELINE },
                { action: 'setDefault', params: { entity: 'parcel', name: 'weight', default: 0 } },
            ], undefined, sourcePath);

            // The same params the method path gets, the migration's source path included.
            expect(adapter.run.mock.calls).toEqual([
                ['ensureTimeline', { ...TIMELINE, _sourcePath: sourcePath }],
                ['removeTimeline', { ...TIMELINE, _sourcePath: sourcePath }],
            ]);
            expect(adapter.ensureTimeline).not.toHaveBeenCalled();
            expect(adapter.removeTimeline).not.toHaveBeenCalled();
            expect(adapter.ensureView).toHaveBeenCalledWith({ name: 'parcels', bundle: 'testbundle', _sourcePath: sourcePath });
            expect(adapter.setDefault).toHaveBeenCalledWith({ entity: 'parcel', name: 'weight', default: 0, _sourcePath: sourcePath });
        });


        it('runs a registered action by name on an adapter without run, in registration order', async () => {
            registry.resetForTests([probe]);
            const callOrder: Array<string> = [];
            const config = createRunAdapter('config', ['ensureTimeline']);
            config.run.mockImplementation(async () => {
                callOrder.push('config.run');
            });
            const store = createMockAdapter('mongodb', ['ensureTimeline']);
            (store.ensureTimeline as jest.Mock<MigrationOperationHandler>).mockImplementation(async () => {
                callOrder.push('mongodb.ensureTimeline');
            });
            executor.registerAdapter(config);
            executor.registerAdapter(store);

            await executor.execute([createMigration({ operations: [{ action: 'ensureTimeline', params: TIMELINE }] })]);

            expect(callOrder).toEqual(['config.run', 'mongodb.ensureTimeline']);
            expect(config.ensureTimeline).not.toHaveBeenCalled();
        });


        it('takes the by-name path again once the probe is removed with resetForTests', async () => {
            registry.resetForTests([probe]);
            const adapter = createRunAdapter('config', ['ensureTimeline']);
            executor.registerAdapter(adapter);

            await executor.applyOperations([{ action: 'ensureTimeline', params: TIMELINE }]);
            expect(adapter.run).toHaveBeenCalledTimes(1);
            expect(adapter.ensureTimeline).not.toHaveBeenCalled();

            registry.resetForTests([]);
            await executor.applyOperations([{ action: 'ensureTimeline', params: TIMELINE }]);
            expect(adapter.run).toHaveBeenCalledTimes(1);
            expect(adapter.ensureTimeline).toHaveBeenCalledTimes(1);
        });


        it('keeps the "no implementation" error for an action the registry does not know, run or not', async () => {
            registry.resetForTests([probe]);
            const adapter = createRunAdapter('config', ['ensureTimeline', 'ensureView'], ['ensureTimeline']);
            executor.registerAdapter(adapter);
            const events: Array<IMigrationOperationEvent> = [];

            await expect(executor.applyOperations([
                { action: 'ensureView', params: { name: 'parcels', bundle: 'testbundle' } },
            ], (event) => events.push(event))).rejects.toThrow(
                'Adapter "config" claims to support "ensureView" but has no implementation',
            );
            expect(adapter.run).not.toHaveBeenCalled();
            expect(events).toMatchObject([{ action: 'ensureView', status: 'failed' }]);
        });


        it('keeps the "no implementation" error for a registered action on an adapter without run or method', async () => {
            registry.resetForTests([probe]);
            const adapter = createMockAdapter('mongodb', []);
            adapter.supports = (action: MigrationAction) => action === 'ensureTimeline';
            executor.registerAdapter(adapter);

            await expect(executor.applyOperations([{ action: 'ensureTimeline', params: TIMELINE }])).rejects.toThrow(
                'Adapter "mongodb" claims to support "ensureTimeline" but has no implementation',
            );
        });


        it('keeps the "no implementation" error for an action property that is no function', async () => {
            const adapter = Object.assign(createMockAdapter('config', []), { ensureView: 'not a handler' });
            adapter.supports = (action: MigrationAction) => action === 'ensureView';
            executor.registerAdapter(adapter);

            await expect(executor.applyOperations([{ action: 'ensureView', params: { name: 'parcels', bundle: 'testbundle' } }])).rejects.toThrow(
                'Adapter "config" claims to support "ensureView" but has no implementation',
            );
        });


        it('calls run and the method named like the action on the adapter itself', async () => {
            registry.resetForTests([probe]);
            const calls: Array<string> = [];
            /** Reaches its own state through `this`, as ConfigMigrationAdapter reaches its context. */
            class SelfReadingAdapter implements MigrationAdapter {
                public readonly name = 'config';
                private readonly _store = 'config tree';

                public supports(action: MigrationAction): boolean {
                    return action === 'ensureTimeline' || action === 'ensureView';
                }

                public async run(action: MigrationAction): Promise<void> {
                    calls.push(`run ${action} on the ${this._store}`);
                }

                public async ensureView(): Promise<void> {
                    calls.push(`ensureView on the ${this._store}`);
                }
            }
            executor.registerAdapter(new SelfReadingAdapter());

            await executor.applyOperations([
                { action: 'ensureTimeline', params: TIMELINE },
                { action: 'ensureView', params: { name: 'parcels', bundle: 'testbundle' } },
            ]);

            expect(calls).toEqual(['run ensureTimeline on the config tree', 'ensureView on the config tree']);
        });


        it('skips an adapter that does not support a registered action, run or not', async () => {
            registry.resetForTests([probe]);
            const adapter = createRunAdapter('config', ['ensureView']);
            executor.registerAdapter(adapter);

            await executor.applyOperations([{ action: 'ensureTimeline', params: TIMELINE }]);

            expect(adapter.run).not.toHaveBeenCalled();
        });


        it('fails a migration on a failing run like on a failing method', async () => {
            registry.resetForTests([probe]);
            const adapter = createRunAdapter('config', ['ensureTimeline']);
            adapter.run.mockRejectedValue(new Error('disk full'));
            executor.registerAdapter(adapter);
            const migration = createMigration({ operations: [{ action: 'ensureTimeline', params: TIMELINE }] });
            const events: Array<IMigrationOperationEvent> = [];

            await expect(executor.execute([migration], (event) => events.push(event))).rejects.toThrow(
                /Migration.*failed: Adapter "config" failed on action "ensureTimeline": disk full/,
            );
            expect(await tracker.isApplied(migration._mid)).toBe(false);
            expect(events).toMatchObject([{ action: 'ensureTimeline', status: 'failed' }]);
            expect(events[0].error).toContain('disk full');
        });


        it('runs the built-in counter, a type only the registry knows, end to end through a real ConfigMigrationAdapter (BQ3)', async () => {
            const root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-executor-registry-'));
            try {
                await writeTree(root, { [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE });
                executor.registerAdapter(new ConfigMigrationAdapter(root));
                const ensureCounter = 'ensureCounter';
                const operations: IMigration['operations'] = [{ action: ensureCounter, params: {
                    _hid: fixtureHid('Counter', 'counter'), name: 'orderNumber', bundle: SAFETY_BUNDLE, label: 'Order number', period: 'week',
                } }];
                const migration = createMigration({ _mid: 'Migration.safety.1', bundle: SAFETY_BUNDLE, operations });
                // No adapter method: with the registry emptied, nothing supports it.
                registry.resetForTests([]);
                expect(executor.supportsAction(ensureCounter)).toBe(false);

                registry.resetForTests();
                expect(registry.get('counter')).toBe(counterConfigType);
                expect(executor.supportsAction(ensureCounter)).toBe(true);
                expect(await executor.classifyOperations(operations)).toEqual(['create']);
                expect(await executor.execute([migration])).toBe(1);

                expect(await tracker.isApplied(migration._mid)).toBe(true);
                expect(await Fs.promises.readFile(Path.join(root, SAFETY_BUNDLE, 'counters', 'orderNumber.counter.yml'), 'utf-8')).toBe([
                    `_hid: ${fixtureHid('Counter', 'counter')}`, 'type: counter', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: orderNumber',
                    'label: Order number', 'period: week', '',
                ].join('\n'));
                expect(await executor.classifyOperations(operations)).toEqual(['unchanged']);
            } finally {
                await Fs.promises.rm(root, { recursive: true, force: true });
            }
        });


        describe('the built-in entity through the real adapters', () => {
            const ENTITY_FILE = Path.join(SAFETY_BUNDLE, 'entities', 'parcel.entity.yml');
            const COLLECTION = `${SAFETY_BUNDLE}__parcel`;
            const REMOVE: IMigration['operations'] = [{ action: 'removeEntity', params: { name: 'parcel', bundle: SAFETY_BUNDLE } }];

            let root: string;
            let config: ConfigMigrationAdapter;
            let mongo: MongoMigrationAdapter;

            const collectionExists = async (): Promise<boolean> => (
                (await Mongoose.connection.db?.listCollections({ name: COLLECTION }).toArray() ?? []).length > 0
            );

            const fileExists = (): Promise<boolean> => Fs.promises.access(Path.join(root, ENTITY_FILE)).then(() => true, () => false);

            beforeEach(async () => {
                root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-executor-entity-'));
                await writeTree(root, {
                    [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE,
                    [ENTITY_FILE]: [
                        `_hid: ${fixtureHid('Entity', 'entity')}`, 'type: entity', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: parcel', 'label: Parcel', 'fields: {}', '',
                    ].join('\n'),
                });
                await Mongoose.connection.db?.collection(COLLECTION).insertOne({ name: 'A parcel' });
                config = new ConfigMigrationAdapter(root);
                mongo = new MongoMigrationAdapter();
                executor.registerAdapter(config);
                executor.registerAdapter(mongo);
            });

            afterEach(async () => {
                await Mongoose.connection.db?.dropCollection(COLLECTION).catch(() => undefined);
                await Mongoose.connection.db?.dropCollection(`${SAFETY_BUNDLE}__consignment`).catch(() => undefined);
                await Fs.promises.rm(root, { recursive: true, force: true });
            });


            it('removeEntity runs config.run and the Mongo method exactly once each, in registration order', async () => {
                const calls: Array<string> = [];
                const configRun = config.run.bind(config);
                const configMethod = jest.spyOn(config, 'removeEntity');
                const run = jest.spyOn(config, 'run').mockImplementation(async (action, params) => {
                    calls.push(`config.run ${action}`);
                    expect(await fileExists()).toBe(true);
                    await configRun(action, params);
                    expect(await fileExists()).toBe(false);
                });
                const mongoRemove = mongo.removeEntity.bind(mongo);
                const mongoMethod = jest.spyOn(mongo, 'removeEntity').mockImplementation(async (params) => {
                    calls.push('mongodb.removeEntity');
                    // The config half is done by now, the data half still to come.
                    expect(await fileExists()).toBe(false);
                    expect(await collectionExists()).toBe(true);
                    await mongoRemove(params);
                });

                await executor.applyOperations(REMOVE);

                expect(calls).toEqual(['config.run removeEntity', 'mongodb.removeEntity']);
                expect(run).toHaveBeenCalledTimes(1);
                expect(mongoMethod).toHaveBeenCalledTimes(1);
                expect(configMethod).not.toHaveBeenCalled();
                expect(await collectionExists()).toBe(false);
            });


            it('with the registry emptied, both adapters run it by name, in the same order and to the same end', async () => {
                registry.resetForTests([]);
                const calls: Array<string> = [];
                const run = jest.spyOn(config, 'run');
                const configRemove = config.removeEntity.bind(config);
                jest.spyOn(config, 'removeEntity').mockImplementation(async (params) => {
                    calls.push('config.removeEntity');
                    await configRemove(params);
                });
                const mongoRemove = mongo.removeEntity.bind(mongo);
                jest.spyOn(mongo, 'removeEntity').mockImplementation(async (params) => {
                    calls.push('mongodb.removeEntity');
                    await mongoRemove(params);
                });

                await executor.applyOperations(REMOVE);

                expect(calls).toEqual(['config.removeEntity', 'mongodb.removeEntity']);
                expect(run).not.toHaveBeenCalled();
                expect(await fileExists()).toBe(false);
                expect(await collectionExists()).toBe(false);
            });


            it('both adapters say what is left of removeEntity through their detectors, and a retry finds its end state reached', async () => {
                expect(await executor.classifyOperations(REMOVE)).toEqual(['update']);

                await executor.applyOperations(REMOVE);
                expect(await fileExists()).toBe(false);
                expect(await collectionExists()).toBe(false);

                expect(await executor.classifyOperations(REMOVE)).toEqual(['unchanged']);
                await expect(executor.applyOperations(REMOVE)).resolves.toBeUndefined();
            });


            it('the Mongo adapter claims no ensureEntity: it reaches the config adapter\'s run alone and creates the file', async () => {
                const mongoSupports = jest.spyOn(mongo, 'supports');
                const run = jest.spyOn(config, 'run');
                const ensure: IMigration['operations'] = [{ action: 'ensureEntity', params: {
                    _hid: fixtureHid('Entity', 'secondEntity'), name: 'carrier', bundle: SAFETY_BUNDLE, label: 'Carrier',
                } }];

                expect(await executor.classifyOperations(ensure)).toEqual(['create']);
                await executor.applyOperations(ensure);

                expect(mongoSupports).toHaveBeenCalledWith('ensureEntity');
                expect(run.mock.calls.map(([action]) => action)).toEqual(['ensureEntity']);
                expect(await Fs.promises.readFile(Path.join(root, SAFETY_BUNDLE, 'entities', 'carrier.entity.yml'), 'utf-8')).toBe([
                    `_hid: ${fixtureHid('Entity', 'secondEntity')}`, 'type: entity', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: carrier', 'label: Carrier', 'fields: {}', '',
                ].join('\n'));
                expect(await executor.classifyOperations(ensure)).toEqual(['unchanged']);
            });


            it('createEntity and renameEntity stay by name on both adapters that claim them', async () => {
                const run = jest.spyOn(config, 'run');
                const created = jest.spyOn(config, 'createEntity');
                const renamedConfig = jest.spyOn(config, 'renameEntity');
                const renamedMongo = jest.spyOn(mongo, 'renameEntity');

                await executor.applyOperations([
                    { action: 'createEntity', params: { name: 'carrier', bundle: SAFETY_BUNDLE, label: 'Carrier' } },
                    { action: 'renameEntity', params: { bundle: SAFETY_BUNDLE, from: 'parcel', to: 'consignment' } },
                ]);

                expect(run).not.toHaveBeenCalled();
                expect(created).toHaveBeenCalledTimes(1);
                expect(renamedConfig).toHaveBeenCalledTimes(1);
                expect(renamedMongo).toHaveBeenCalledTimes(1);
            });
        });


        describe('the built-in field through the real adapters', () => {
            const NOTE = fixtureHid('Field__string', 'noteField');
            const WIDTH = fixtureHid('Field__number', 'widthField');
            const NOTE_FILE = Path.join(SAFETY_BUNDLE, 'fields', 'note.field.yml');
            const WIDTH_FILE = Path.join(SAFETY_BUNDLE, 'fields', 'width.field.yml');
            const WIDTH_DOCUMENT = [
                `_hid: ${WIDTH}`, 'type: field', 'fieldType: number', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: width', 'label: Width', 'defaultValue: 5', '',
            ].join('\n');
            const COLLECTION = `${SAFETY_BUNDLE}__parcel`;
            const ON_PARCEL = { entity: 'parcel', bundle: SAFETY_BUNDLE };
            const ENSURE: IMigration['operations'] = [{ action: 'ensureField', params: { _hid: WIDTH, ...ON_PARCEL, name: 'width', fieldType: 'number', label: 'Width', default: 5 } }];
            const REMOVE: IMigration['operations'] = [{ action: 'removeField', params: { ...ON_PARCEL, name: 'note' } }];

            let root: string;
            let config: ConfigMigrationAdapter;
            let mongo: MongoMigrationAdapter;

            const fileExists = (file: string): Promise<boolean> => Fs.promises.access(Path.join(root, file)).then(() => true, () => false);

            const readFile = (file: string): Promise<string> => Fs.promises.readFile(Path.join(root, file), 'utf-8');

            const parcel = async () => Mongoose.connection.db?.collection(COLLECTION).findOne({});

            beforeEach(async () => {
                root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-executor-field-'));
                await writeTree(root, {
                    [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE,
                    [Path.join(SAFETY_BUNDLE, 'entities', 'parcel.entity.yml')]: [
                        `_hid: ${fixtureHid('Entity', 'entity')}`, 'type: entity', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: parcel', 'label: Parcel', 'fields:', `  note: ${NOTE}`, '',
                    ].join('\n'),
                    [NOTE_FILE]: [`_hid: ${NOTE}`, 'type: field', 'fieldType: string', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: note', 'label: Note', ''].join('\n'),
                });
                await Mongoose.connection.db?.collection(COLLECTION).insertOne({ note: 'Fragile' });
                config = new ConfigMigrationAdapter(root);
                mongo = new MongoMigrationAdapter();
                executor.registerAdapter(config);
                executor.registerAdapter(mongo);
            });

            afterEach(async () => {
                await Mongoose.connection.db?.dropCollection(COLLECTION).catch(() => undefined);
                await Fs.promises.rm(root, { recursive: true, force: true });
            });


            it('ensureField runs config.run and the Mongo method exactly once each, in registration order', async () => {
                const calls: Array<string> = [];
                const configRun = config.run.bind(config);
                const configMethod = jest.spyOn(config, 'ensureField');
                const run = jest.spyOn(config, 'run').mockImplementation(async (action, params) => {
                    calls.push(`config.run ${action}`);
                    expect(await fileExists(WIDTH_FILE)).toBe(false);
                    await configRun(action, params);
                });
                const mongoEnsure = mongo.ensureField.bind(mongo);
                const mongoMethod = jest.spyOn(mongo, 'ensureField').mockImplementation(async (params) => {
                    calls.push('mongodb.ensureField');
                    // The config half is done by now, the data half still to come.
                    expect(await fileExists(WIDTH_FILE)).toBe(true);
                    expect((await parcel())?.width).toBeUndefined();
                    await mongoEnsure(params);
                });

                await executor.applyOperations(ENSURE);

                expect(calls).toEqual(['config.run ensureField', 'mongodb.ensureField']);
                expect(run).toHaveBeenCalledTimes(1);
                expect(mongoMethod).toHaveBeenCalledTimes(1);
                expect(configMethod).not.toHaveBeenCalled();
                expect(await readFile(WIDTH_FILE)).toBe(WIDTH_DOCUMENT);
                expect((await parcel())?.width).toBe(5);
            });


            it('removeField runs config.run and the Mongo method exactly once each, in registration order', async () => {
                const calls: Array<string> = [];
                const configRun = config.run.bind(config);
                const configMethod = jest.spyOn(config, 'removeField');
                const run = jest.spyOn(config, 'run').mockImplementation(async (action, params) => {
                    calls.push(`config.run ${action}`);
                    expect(await fileExists(NOTE_FILE)).toBe(true);
                    await configRun(action, params);
                });
                const mongoRemove = mongo.removeField.bind(mongo);
                const mongoMethod = jest.spyOn(mongo, 'removeField').mockImplementation(async (params) => {
                    calls.push('mongodb.removeField');
                    // The config half is done by now, the data half still to come.
                    expect(await fileExists(NOTE_FILE)).toBe(false);
                    expect((await parcel())?.note).toBe('Fragile');
                    await mongoRemove(params);
                });

                await executor.applyOperations(REMOVE);

                expect(calls).toEqual(['config.run removeField', 'mongodb.removeField']);
                expect(run).toHaveBeenCalledTimes(1);
                expect(mongoMethod).toHaveBeenCalledTimes(1);
                expect(configMethod).not.toHaveBeenCalled();
                expect((await parcel())?.note).toBeUndefined();
            });


            it('with the registry emptied, both adapters run them by name, in the same order and to the same end', async () => {
                registry.resetForTests([]);
                const calls: Array<string> = [];
                const run = jest.spyOn(config, 'run');
                const configEnsure = config.ensureField.bind(config);
                jest.spyOn(config, 'ensureField').mockImplementation(async (params) => {
                    calls.push('config.ensureField');
                    await configEnsure(params);
                });
                const mongoEnsure = mongo.ensureField.bind(mongo);
                jest.spyOn(mongo, 'ensureField').mockImplementation(async (params) => {
                    calls.push('mongodb.ensureField');
                    await mongoEnsure(params);
                });
                const configRemove = config.removeField.bind(config);
                jest.spyOn(config, 'removeField').mockImplementation(async (params) => {
                    calls.push('config.removeField');
                    await configRemove(params);
                });
                const mongoRemove = mongo.removeField.bind(mongo);
                jest.spyOn(mongo, 'removeField').mockImplementation(async (params) => {
                    calls.push('mongodb.removeField');
                    await mongoRemove(params);
                });

                await executor.applyOperations([...ENSURE, ...REMOVE]);

                expect(calls).toEqual(['config.ensureField', 'mongodb.ensureField', 'config.removeField', 'mongodb.removeField']);
                expect(run).not.toHaveBeenCalled();
                expect(await readFile(WIDTH_FILE)).toBe(WIDTH_DOCUMENT);
                expect(await fileExists(NOTE_FILE)).toBe(false);
                expect(await parcel()).toMatchObject({ width: 5 });
                expect((await parcel())?.note).toBeUndefined();
            });


            it('both adapters say what is left of ensureField and removeField through their detectors, and a retry finds its end state reached', async () => {
                expect(await executor.classifyOperations([...ENSURE, ...REMOVE])).toEqual(['create', 'update']);

                await executor.applyOperations([...ENSURE, ...REMOVE]);
                expect(await executor.classifyOperations([...ENSURE, ...REMOVE])).toEqual(['unchanged', 'unchanged']);

                // The yml matching says nothing about the data work the second adapter would still do.
                await Mongoose.connection.db?.collection(COLLECTION).insertOne({ note: 'Heavy' });
                expect(await executor.classifyOperations(ENSURE)).toEqual(['update']);
                expect(await executor.classifyOperations(REMOVE)).toEqual(['update']);

                await expect(executor.applyOperations([...ENSURE, ...REMOVE])).resolves.toBeUndefined();
                expect(await executor.classifyOperations([...ENSURE, ...REMOVE])).toEqual(['unchanged', 'unchanged']);
            });


            it('a standalone ensureField is found by its hid, the Mongo method has no default to fill, and a name another hid holds is refused before it', async () => {
                const mongoMethod = jest.spyOn(mongo, 'ensureField');
                const standalone: IMigration['operations'] = [{ action: 'ensureField', params: { _hid: WIDTH, bundle: SAFETY_BUNDLE, name: 'width', fieldType: 'number', label: 'Width', options: { min: 0 } } }];

                expect(await executor.classifyOperations(standalone)).toEqual(['create']);
                await executor.applyOperations(standalone);

                expect(mongoMethod).toHaveBeenCalledTimes(1);
                expect(await readFile(WIDTH_FILE)).toBe([
                    `_hid: ${WIDTH}`, 'type: field', 'fieldType: number', `bundle: ${SAFETY_BUNDLE_HID}`, 'name: width', 'label: Width', 'options:', '  min: 0', '',
                ].join('\n'));
                expect(await executor.classifyOperations(standalone)).toEqual(['unchanged']);

                mongoMethod.mockClear();
                const taken: IMigration['operations'] = [{ action: 'ensureField', params: { _hid: fixtureHid('Field__string', 'field'), bundle: SAFETY_BUNDLE, name: 'note', fieldType: 'string' } }];
                await expect(executor.applyOperations(taken)).rejects.toThrow('Adapter "config" failed on action "ensureField": Field "note" already exists in bundle');
                expect(mongoMethod).not.toHaveBeenCalled();
            });


            it('the field instructions stay by name on the adapters that claim them', async () => {
                const run = jest.spyOn(config, 'run');
                const configMethods = [
                    jest.spyOn(config, 'ensureFieldInEntity'), jest.spyOn(config, 'addField'), jest.spyOn(config, 'renameField'),
                    jest.spyOn(config, 'changeFieldType'), jest.spyOn(config, 'setDefault'),
                ];
                const mongoMethods = [
                    jest.spyOn(mongo, 'addField'), jest.spyOn(mongo, 'renameField'), jest.spyOn(mongo, 'changeFieldType'), jest.spyOn(mongo, 'setDefault'),
                ];

                expect(mongo.supports('ensureFieldInEntity')).toBe(false);
                await executor.applyOperations([
                    { action: 'ensureFieldInEntity', params: { ...ON_PARCEL, bundleHid: SAFETY_BUNDLE_HID, key: 'remark', field: NOTE } },
                    { action: 'addField', params: { _hid: WIDTH, ...ON_PARCEL, name: 'width', fieldType: 'number', label: 'Width' } },
                    { action: 'renameField', params: { ...ON_PARCEL, from: 'width', to: 'breadth', label: 'Breadth' } },
                    { action: 'changeFieldType', params: { ...ON_PARCEL, name: 'breadth', from: 'number', to: 'string' } },
                    { action: 'setDefault', params: { ...ON_PARCEL, name: 'breadth', default: 'wide' } },
                ]);

                expect(run).not.toHaveBeenCalled();
                for (const method of [...configMethods, ...mongoMethods]) {
                    expect(method).toHaveBeenCalledTimes(1);
                }
                expect((await parcel())?.breadth).toBe('wide');
            });
        });
    });
});
