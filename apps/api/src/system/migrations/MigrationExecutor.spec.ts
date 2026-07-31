import { jest } from '@jest/globals';
import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import MigrationExecutor from './MigrationExecutor.js';
import MigrationTracker from './MigrationTracker.js';
import type MigrationAdapter from './MigrationAdapter.js';
import type { IMigration, IMigrationOperationEvent, MigrationAction } from 'herp-types';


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
        (adapter as any)[action] = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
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
            (adapter.ensureEntity as jest.Mock).mockRejectedValue(new Error('DB connection lost'));
            executor.registerAdapter(adapter);

            const migration = createMigration();

            await expect(executor.execute([migration])).rejects.toThrow(/Migration.*failed.*DB connection lost/);

            // Should not be marked as applied
            const isApplied = await tracker.isApplied(migration._mid);
            expect(isApplied).toBe(false);
        });


        it('should stop execution on first failure', async () => {
            const adapter = createMockAdapter('config', ['ensureEntity', 'addField']);
            (adapter.ensureEntity as jest.Mock).mockRejectedValue(new Error('fail'));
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
});
