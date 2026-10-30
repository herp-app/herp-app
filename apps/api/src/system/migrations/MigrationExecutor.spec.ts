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
 * ConfigMigrationAdapter.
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
    });
});
