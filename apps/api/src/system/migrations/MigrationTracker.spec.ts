import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import MigrationTracker from './MigrationTracker.js';
import type { IMigration } from 'herp-types';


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


describe('MigrationTracker', () => {
    let mongoServer: MongoMemoryServer;
    let tracker: MigrationTracker;

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
        tracker = new MigrationTracker();
        tracker.init();
    });

    afterEach(async () => {
        // Clean up collections between tests
        const collections = Mongoose.connection.collections;
        for (const key in collections) {
            await collections[key].deleteMany({});
        }
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });


    describe('markApplied / isApplied', () => {

        it('should mark a migration as applied', async () => {
            const migration = createMigration();

            await tracker.markApplied(migration);

            const isApplied = await tracker.isApplied(migration._mid);
            expect(isApplied).toBe(true);
        });


        it('should return false for non-applied migration', async () => {
            const isApplied = await tracker.isApplied('Migration.nonexistent.1');
            expect(isApplied).toBe(false);
        });


        it('should overwrite a failed migration as applied', async () => {
            const migration = createMigration();

            await tracker.markFailed(migration, 'some error');
            expect(await tracker.isApplied(migration._mid)).toBe(false);

            await tracker.markApplied(migration);
            expect(await tracker.isApplied(migration._mid)).toBe(true);
        });
    });


    describe('markFailed', () => {

        it('should mark a migration as failed with error', async () => {
            const migration = createMigration();

            await tracker.markFailed(migration, 'Connection timeout');

            const isApplied = await tracker.isApplied(migration._mid);
            expect(isApplied).toBe(false);

            const applied = await tracker.getAppliedMigrations();
            expect(applied).toHaveLength(0);
        });
    });


    describe('getAppliedMigrations', () => {

        it('should return all applied migrations', async () => {
            await tracker.markApplied(createMigration({ _mid: 'Migration.a.1', bundle: 'a' }));
            await tracker.markApplied(createMigration({ _mid: 'Migration.b.1', bundle: 'b' }));
            await tracker.markFailed(createMigration({ _mid: 'Migration.c.1', bundle: 'c' }), 'error');

            const applied = await tracker.getAppliedMigrations();

            expect(applied).toHaveLength(2);
            const mids = applied.map((m) => m._mid);
            expect(mids).toContain('Migration.a.1');
            expect(mids).toContain('Migration.b.1');
        });
    });


    describe('filterPending', () => {

        it('should return only migrations not yet applied', async () => {
            await tracker.markApplied(createMigration({ _mid: 'Migration.test.1', sequence: 1 }));

            const allMigrations = [
                createMigration({ _mid: 'Migration.test.1', sequence: 1 }),
                createMigration({ _mid: 'Migration.test.2', sequence: 2 }),
                createMigration({ _mid: 'Migration.test.3', sequence: 3 }),
            ];

            const pending = await tracker.filterPending(allMigrations);

            expect(pending).toHaveLength(2);
            expect(pending[0]._mid).toBe('Migration.test.2');
            expect(pending[1]._mid).toBe('Migration.test.3');
        });


        it('should return all migrations when none are applied', async () => {
            const migrations = [
                createMigration({ _mid: 'Migration.test.1', sequence: 1 }),
                createMigration({ _mid: 'Migration.test.2', sequence: 2 }),
            ];

            const pending = await tracker.filterPending(migrations);

            expect(pending).toHaveLength(2);
        });
    });


    describe('version manifest', () => {

        it('should return null for fresh install', async () => {
            const manifest = await tracker.getVersionManifest();
            expect(manifest).toBeNull();
        });


        it('should create and read version manifest', async () => {
            await tracker.setVersionManifest({
                herp: '1.0.0',
                bundles: { masterdata: '1.0.0' },
                services: {},
            });

            const manifest = await tracker.getVersionManifest();

            expect(manifest).not.toBeNull();
            expect(manifest!.herp).toBe('1.0.0');
            expect(manifest!.bundles!.masterdata).toBe('1.0.0');
        });


        it('should update existing version manifest', async () => {
            await tracker.setVersionManifest({
                herp: '1.0.0',
                bundles: {},
                services: {},
            });

            await tracker.setVersionManifest({
                herp: '1.1.0',
                bundles: { masterdata: '2.0.0' },
                services: { 'article-service': '1.0.0' },
            });

            const manifest = await tracker.getVersionManifest();

            expect(manifest!.herp).toBe('1.1.0');
            expect(manifest!.bundles!.masterdata).toBe('2.0.0');
            expect(manifest!.services!['article-service']).toBe('1.0.0');
        });
    });


    describe('service completion marker', () => {

        it('records and reads what this environment completed, fresh manifest included', async () => {
            expect(await tracker.getServiceVersion('shipping-svc')).toBeUndefined();

            await tracker.setServiceVersion('shipping-svc', '1.2.0');

            expect(await tracker.getServiceVersion('shipping-svc')).toBe('1.2.0');
        });


        // Service names carry dots (`shipping.herp.app`) — a dotted $set path would explode the
        // name into nested objects. The whole-map write must keep the key one key.
        it('keeps a dotted service name one key', async () => {
            await tracker.setServiceVersion('shipping.herp.app', '2.0.0');

            const manifest = await tracker.getVersionManifest();
            expect(manifest!.services!['shipping.herp.app']).toBe('2.0.0');
            expect(await tracker.getServiceVersion('shipping.herp.app')).toBe('2.0.0');
        });


        // Two services completing at once must not lose each other's write — the read-modify-write
        // is serialised through a chain.
        it('keeps concurrent completions of different services', async () => {
            await Promise.all([
                tracker.setServiceVersion('one', '1.0.0'),
                tracker.setServiceVersion('two', '2.0.0'),
                tracker.setServiceVersion('three', '3.0.0'),
            ]);

            const manifest = await tracker.getVersionManifest();
            expect(manifest!.services).toMatchObject({ one: '1.0.0', two: '2.0.0', three: '3.0.0' });
        });
    });


    describe('clearMigrationsForBundle', () => {

        it('should delete all applied migrations for a bundle', async () => {
            await tracker.markApplied(createMigration({ _mid: 'Migration.masterdata.1', bundle: 'masterdata', sequence: 1 }));
            await tracker.markApplied(createMigration({ _mid: 'Migration.masterdata.2', bundle: 'masterdata', sequence: 2 }));
            await tracker.markApplied(createMigration({ _mid: 'Migration.shipping.1', bundle: 'shipping', sequence: 1 }));

            const deletedCount = await tracker.clearMigrationsForBundle('masterdata');

            expect(deletedCount).toBe(2);

            const remaining = await tracker.getAppliedMigrations();
            expect(remaining).toHaveLength(1);
            expect(remaining[0].bundle).toBe('shipping');
        });
    });


    describe('init', () => {

        it('should throw if methods called before init', async () => {
            const uninitializedTracker = new MigrationTracker();

            await expect(uninitializedTracker.getAppliedMigrations())
                .rejects.toThrow('MigrationTracker not initialized');
        });
    });
});
