import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import { jest } from '@jest/globals';
import Mongoose from 'mongoose';
import nconf from 'nconf';
import { MongoMemoryServer } from 'mongodb-memory-server';
import MigrationService from './MigrationService.js';
import type MigrationAdapter from './MigrationAdapter.js';
import type { ConfigChangeKind, IMigration, MigrationAction } from 'herp-types';

/**
 * @file Tests of MigrationService against an in-memory Mongo: boot runs (on-demand migrations
 * excepted), applying and creating migrations (config-only ones written only on request), version
 * bookkeeping and status.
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


function createMockAdapter(name: string, supportedActions: MigrationAction[], opts?: { withoutChangeKind?: boolean }): MigrationAdapter {
    const adapter: MigrationAdapter = {
        name,
        supports: (action: MigrationAction) => supportedActions.includes(action),
    };
    for (const action of supportedActions) {
        (adapter as any)[action] = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
    }
    if (!opts?.withoutChangeKind) {
        adapter.changeKind = jest.fn<() => Promise<ConfigChangeKind>>().mockResolvedValue('update');
    }
    return adapter;
}


async function writeMigrationFile(baseDir: string, relativePath: string, migration: IMigration) {
    const fullPath = Path.join(baseDir, relativePath);
    await Fs.promises.mkdir(Path.dirname(fullPath), { recursive: true });
    await Fs.promises.writeFile(fullPath, yaml.dump(migration));
}


async function writeVersionFile(baseDir: string, manifest: { herp: string; bundles?: Record<string, string>; apps?: Record<string, string> }) {
    await Fs.promises.writeFile(Path.join(baseDir, 'version.yml'), yaml.dump(manifest));
}


describe('MigrationService', () => {
    let mongoServer: MongoMemoryServer;
    let tmpDir: string;

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
    });

    beforeEach(async () => {
        tmpDir = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-migration-svc-'));
        // Reset singleton between tests
        (MigrationService as any).instance = undefined;
    });

    afterEach(async () => {
        await Fs.promises.rm(tmpDir, { recursive: true, force: true });
        const collections = Mongoose.connection.collections;
        for (const key in collections) {
            await collections[key].deleteMany({});
        }
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });


    describe('singleton', () => {

        it('should return the same instance', () => {
            const a = MigrationService.getInstance();
            const b = MigrationService.getInstance();
            expect(a).toBe(b);
        });
    });


    describe('init', () => {

        it('should initialize with no migrations on disk', async () => {
            const app = MigrationService.getInstance();
            app.registerAdapter(createMockAdapter('test', ['ensureEntity']));

            await app.init(tmpDir);

            const status = await app.getStatus();
            expect(status.onDisk).toHaveLength(0);
            expect(status.applied).toHaveLength(0);
            expect(status.pending).toHaveLength(0);
        });


        it('should load and execute pending migrations', async () => {
            const migration = createMigration();
            await writeMigrationFile(tmpDir, 'testbundle/migrations/0001__test.migration.yml', migration);

            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['ensureEntity']);
            app.registerAdapter(adapter);

            await app.init(tmpDir);

            expect((adapter.ensureEntity as jest.Mock)).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'test', bundle: 'testbundle' }),
            );

            const status = await app.getStatus();
            expect(status.onDisk).toHaveLength(1);
            expect(status.applied).toHaveLength(1);
            expect(status.pending).toHaveLength(0);
        });


        it('never runs an on-demand migration at boot, but runs it when asked', async () => {
            const migration = createMigration({ _mid: 'Migration.testbundle.2', sequence: 2, onDemand: true });
            await writeMigrationFile(tmpDir, 'testbundle/migrations/0002__on-demand.migration.yml', migration);

            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['ensureEntity']);
            app.registerAdapter(adapter);

            await app.init(tmpDir);
            expect(adapter.ensureEntity as jest.Mock).not.toHaveBeenCalled();

            const result = await app.runMigration('Migration.testbundle.2');
            expect(result).toEqual(expect.objectContaining({ mid: 'Migration.testbundle.2', applied: true }));
            expect(adapter.ensureEntity as jest.Mock).toHaveBeenCalledTimes(1);

            // A second boot still leaves it alone, a second request runs it again.
            await app.init(tmpDir);
            expect(adapter.ensureEntity as jest.Mock).toHaveBeenCalledTimes(1);
            await app.runMigration('Migration.testbundle.2');
            expect(adapter.ensureEntity as jest.Mock).toHaveBeenCalledTimes(2);
        });


        it('should skip already applied migrations on re-init', async () => {
            const migration = createMigration();
            await writeMigrationFile(tmpDir, 'testbundle/migrations/0001__test.migration.yml', migration);

            // First init - applies the migration
            const service1 = MigrationService.getInstance();
            const adapter1 = createMockAdapter('test', ['ensureEntity']);
            service1.registerAdapter(adapter1);
            await service1.init(tmpDir);
            expect((adapter1.ensureEntity as jest.Mock)).toHaveBeenCalledTimes(1);

            // Reset singleton, re-init - should NOT re-apply
            (MigrationService as any).instance = undefined;
            const service2 = MigrationService.getInstance();
            const adapter2 = createMockAdapter('test', ['ensureEntity']);
            service2.registerAdapter(adapter2);
            await service2.init(tmpDir);

            expect((adapter2.ensureEntity as jest.Mock)).not.toHaveBeenCalled();
        });


        it('should execute multiple migrations in sequence order', async () => {
            const callOrder: string[] = [];

            await writeMigrationFile(
                tmpDir,
                'masterdata/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.1',
                    bundle: 'masterdata',
                    sequence: 1,
                    operations: [{ action: 'ensureEntity', params: { name: 'article', bundle: 'masterdata' } }],
                }),
            );
            await writeMigrationFile(
                tmpDir,
                'masterdata/migrations/0002__add-field.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.2',
                    bundle: 'masterdata',
                    sequence: 2,
                    operations: [{ action: 'addField', params: { entity: 'article', name: 'title', fieldType: 'string' } }],
                }),
            );

            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['ensureEntity', 'addField']);
            (adapter.ensureEntity as jest.Mock).mockImplementation(async () => { callOrder.push('ensureEntity'); });
            (adapter.addField as jest.Mock).mockImplementation(async () => { callOrder.push('addField'); });
            app.registerAdapter(adapter);

            await app.init(tmpDir);

            expect(callOrder).toEqual(['ensureEntity', 'addField']);

            const status = await app.getStatus();
            expect(status.applied).toHaveLength(2);
            expect(status.pending).toHaveLength(0);
        });
    });


    describe('applyMigration', () => {

        it('should apply a single migration directly', async () => {
            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['ensureEntity']);
            app.registerAdapter(adapter);
            await app.init(tmpDir);

            const migration = createMigration();
            await app.applyMigration(migration);

            expect((adapter.ensureEntity as jest.Mock)).toHaveBeenCalledWith(
                { name: 'test', bundle: 'testbundle' },
            );
        });
    });


    describe('createAndApplyMigration', () => {

        it('should create a migration file on disk and apply it', async () => {
            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['addField']);
            app.registerAdapter(adapter);
            await app.init(tmpDir);

            const result = await app.createAndApplyMigration(
                'masterdata',
                'user',
                'Add title field',
                [{ action: 'addField', params: { entity: 'article', name: 'title', fieldType: 'string' } }],
            );

            // Check returned migration
            expect(result._mid).toBe('Migration.masterdata.1');
            expect(result.sequence).toBe(1);
            expect(result.bundle).toBe('masterdata');
            expect(result.source).toBe('user');

            // Check file was created on disk
            const migrationDir = Path.join(tmpDir, 'masterdata', 'migrations');
            const files = await Fs.promises.readdir(migrationDir);
            expect(files).toHaveLength(1);
            expect(files[0]).toBe('0001__add-title-field.migration.yml');

            // Check adapter was called
            expect((adapter.addField as jest.Mock)).toHaveBeenCalledWith(
                { entity: 'article', name: 'title', fieldType: 'string' },
            );

            // Check migration was tracked as applied
            const status = await app.getStatus();
            expect(status.applied).toHaveLength(1);
        });


        it('should auto-increment sequence numbers', async () => {
            // Pre-existing migration on disk
            await writeMigrationFile(
                tmpDir,
                'masterdata/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.1',
                    bundle: 'masterdata',
                    sequence: 1,
                }),
            );

            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['ensureEntity', 'addField']);
            app.registerAdapter(adapter);
            await app.init(tmpDir);

            const result = await app.createAndApplyMigration(
                'masterdata',
                'user',
                'Add field',
                [{ action: 'addField', params: { entity: 'test', name: 'x', fieldType: 'string' } }],
            );

            expect(result.sequence).toBe(2);
            expect(result._mid).toBe('Migration.masterdata.2');

            // Verify file on disk
            const files = await Fs.promises.readdir(Path.join(tmpDir, 'masterdata', 'migrations'));
            expect(files).toContain('0002__add-field.migration.yml');
        });


        it('should skip migration creation when no changes detected', async () => {
            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['ensureForm']);
            // Add a detector that reports the configuration already says this
            (adapter as any).changeKind = jest.fn<() => Promise<ConfigChangeKind>>().mockResolvedValue('unchanged');
            app.registerAdapter(adapter);
            await app.init(tmpDir);

            const result = await app.createAndApplyMigration(
                'masterdata',
                'user',
                'Update form',
                [{ action: 'ensureForm', params: { name: 'myForm', bundle: 'masterdata', label: 'My Form' } }],
            );

            // Should return null
            expect(result).toBeNull();

            // No migration file should be created
            const migrationDir = Path.join(tmpDir, 'masterdata', 'migrations');
            await expect(Fs.promises.readdir(migrationDir)).rejects.toThrow();

            // Adapter action should NOT have been called
            expect((adapter as unknown as Record<string, jest.Mock>).ensureForm).not.toHaveBeenCalled();
        });


        // The ymls the ensure ops write already hold the state; a file would only repeat them.
        it('applies a config-only migration without a file or tracker entry by default', async () => {
            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['ensureForm']);
            app.registerAdapter(adapter);
            await app.init(tmpDir);

            const result = await app.createAndApplyMigration(
                'masterdata',
                'user',
                'Update form',
                [{ action: 'ensureForm', params: { name: 'myForm', bundle: 'masterdata', label: 'My Form' } }],
            );

            expect(result).toBeNull();
            expect((adapter as unknown as Record<string, jest.Mock>).ensureForm).toHaveBeenCalled();
            await expect(Fs.promises.readdir(Path.join(tmpDir, 'masterdata', 'migrations'))).rejects.toThrow();
            expect((await app.getStatus()).applied).toHaveLength(0);
        });


        it('writes a config-only migration when writeEnsureMigrations is on', async () => {
            nconf.set('configurationManagement:writeEnsureMigrations', 'on');
            try {
                const app = MigrationService.getInstance();
                const adapter = createMockAdapter('test', ['ensureForm']);
                app.registerAdapter(adapter);
                await app.init(tmpDir);

                const result = await app.createAndApplyMigration(
                    'masterdata',
                    'user',
                    'Update form',
                    [{ action: 'ensureForm', params: { name: 'myForm', bundle: 'masterdata', label: 'My Form' } }],
                );

                expect(result?._mid).toBe('Migration.masterdata.1');
                const files = await Fs.promises.readdir(Path.join(tmpDir, 'masterdata', 'migrations'));
                expect(files).toHaveLength(1);
            } finally {
                nconf.set('configurationManagement:writeEnsureMigrations', undefined);
            }
        });


        // One data-bearing operation makes the whole migration run-once, so it keeps its file.
        it('writes a migration that mixes ensure ops with a data change', async () => {
            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['ensureField', 'renameField']);
            app.registerAdapter(adapter);
            await app.init(tmpDir);

            const result = await app.createAndApplyMigration(
                'masterdata',
                'user',
                'Rename field',
                [
                    { action: 'ensureField', params: { name: 'title', bundle: 'masterdata' } },
                    { action: 'renameField', params: { entity: 'article', from: 'name', to: 'title' } },
                ],
            );

            expect(result?._mid).toBe('Migration.masterdata.1');
            const files = await Fs.promises.readdir(Path.join(tmpDir, 'masterdata', 'migrations'));
            expect(files).toEqual(['0001__rename-field.migration.yml']);
        });


        // An adapter that cannot say makes no claim, and "I cannot tell" is not "nothing to do".
        // Treating it as nothing is how a migration that only runs a script — no adapter answers for
        // `script` or `databaseScript` — was silently dropped instead of applied.
        it('creates the migration when no adapter can say what an operation would do', async () => {
            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['addField'], { withoutChangeKind: true });
            app.registerAdapter(adapter);
            await app.init(tmpDir);

            const result = await app.createAndApplyMigration(
                'masterdata',
                'user',
                'Add field',
                [{ action: 'addField', params: { entity: 'test', name: 'x', fieldType: 'string' } }],
            );

            expect(result).not.toBeNull();
            expect((adapter as unknown as { addField: jest.Mock }).addField).toHaveBeenCalled();
        });


        it('creates the migration when one adapter reports work and another cannot say', async () => {
            const app = MigrationService.getInstance();

            // Adapter that answers, and answers "there is work"
            const configAdapter = createMockAdapter('config', ['addField']);
            (configAdapter as any).changeKind = jest.fn<() => Promise<ConfigChangeKind>>().mockResolvedValue('update');

            // Adapter that does not answer at all (like MongoMigrationAdapter)
            const mongoAdapter = createMockAdapter('mongo', ['addField'], { withoutChangeKind: true });

            app.registerAdapter(configAdapter);
            app.registerAdapter(mongoAdapter);
            await app.init(tmpDir);

            const result = await app.createAndApplyMigration(
                'masterdata',
                'user',
                'Add field',
                [{ action: 'addField', params: { entity: 'test', name: 'x', fieldType: 'string' } }],
            );

            expect(result).not.toBeNull();
            expect(result!.sequence).toBe(1);
        });


        it('should sanitize the label for the filename', async () => {
            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['addField']);
            app.registerAdapter(adapter);
            await app.init(tmpDir);

            await app.createAndApplyMigration(
                'masterdata',
                'user',
                'Add "Special" Field!!!',
                [{ action: 'addField', params: { entity: 'test', name: 'x', fieldType: 'string' } }],
            );

            const files = await Fs.promises.readdir(Path.join(tmpDir, 'masterdata', 'migrations'));
            expect(files[0]).toBe('0001__add-special-field.migration.yml');
        });
    });


    describe('getStatus', () => {

        it('should return on-disk, applied, and pending counts', async () => {
            await writeMigrationFile(
                tmpDir,
                'masterdata/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.1',
                    bundle: 'masterdata',
                    sequence: 1,
                }),
            );
            await writeMigrationFile(
                tmpDir,
                'masterdata/migrations/0002__second.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.2',
                    bundle: 'masterdata',
                    sequence: 2,
                }),
            );

            const app = MigrationService.getInstance();
            app.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await app.init(tmpDir);

            const status = await app.getStatus();
            expect(status.onDisk).toHaveLength(2);
            expect(status.applied).toHaveLength(2);
            expect(status.pending).toHaveLength(0);
        });
    });


    describe('version bumps', () => {

        it('should store version manifest on first init', async () => {
            await writeVersionFile(tmpDir, {
                herp: '1.0.0',
                bundles: { masterdata: '1.0.0' },
                apps: {},
            });

            const app = MigrationService.getInstance();
            app.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await app.init(tmpDir);

            // Re-init with same version should not throw
            (MigrationService as any).instance = undefined;
            const service2 = MigrationService.getInstance();
            service2.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await expect(service2.init(tmpDir)).resolves.not.toThrow();
        });


        it('should cleanup migration files on version bump', async () => {
            await writeMigrationFile(
                tmpDir,
                'masterdata/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.1',
                    bundle: 'masterdata',
                    sequence: 1,
                }),
            );

            // First init with v1.0.0
            await writeVersionFile(tmpDir, {
                herp: '1.0.0',
                bundles: { masterdata: '1.0.0' },
                apps: {},
            });

            const service1 = MigrationService.getInstance();
            service1.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await service1.init(tmpDir);

            // Verify file exists after first init
            const migrationDir = Path.join(tmpDir, 'masterdata', 'migrations');
            let files = await Fs.promises.readdir(migrationDir);
            expect(files).toHaveLength(1);

            // Bump version to 2.0.0
            await writeVersionFile(tmpDir, {
                herp: '1.0.0',
                bundles: { masterdata: '2.0.0' },
                apps: {},
            });

            // Re-init should detect version bump and cleanup
            (MigrationService as any).instance = undefined;
            const service2 = MigrationService.getInstance();
            service2.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await service2.init(tmpDir);

            // Migration file should be deleted
            files = await Fs.promises.readdir(migrationDir);
            expect(files).toHaveLength(0);
        });


        it('should only cleanup migrations for the bumped bundle', async () => {
            // Create migration files for two bundles
            await writeMigrationFile(
                tmpDir,
                'masterdata/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.1',
                    bundle: 'masterdata',
                    sequence: 1,
                }),
            );
            await writeMigrationFile(
                tmpDir,
                'shipping/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.shipping.1',
                    bundle: 'shipping',
                    sequence: 1,
                }),
            );

            // First init
            await writeVersionFile(tmpDir, {
                herp: '1.0.0',
                bundles: { masterdata: '1.0.0', shipping: '1.0.0' },
                apps: {},
            });

            const service1 = MigrationService.getInstance();
            service1.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await service1.init(tmpDir);

            // Bump only masterdata
            await writeVersionFile(tmpDir, {
                herp: '1.0.0',
                bundles: { masterdata: '2.0.0', shipping: '1.0.0' },
                apps: {},
            });

            (MigrationService as any).instance = undefined;
            const service2 = MigrationService.getInstance();
            service2.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await service2.init(tmpDir);

            // Masterdata migrations should be deleted
            const masterdataFiles = await Fs.promises.readdir(
                Path.join(tmpDir, 'masterdata', 'migrations'),
            );
            expect(masterdataFiles).toHaveLength(0);

            // Shipping migrations should remain
            const shippingFiles = await Fs.promises.readdir(
                Path.join(tmpDir, 'shipping', 'migrations'),
            );
            expect(shippingFiles).toHaveLength(1);
        });


        it('should also cleanup migrations in _migrations directory', async () => {
            // Migration in shared _migrations directory
            await writeMigrationFile(
                tmpDir,
                '_migrations/0001__core.migration.yml',
                createMigration({
                    _mid: 'Migration.core.1',
                    bundle: 'core',
                    sequence: 1,
                }),
            );

            // First init
            await writeVersionFile(tmpDir, {
                herp: '1.0.0',
                bundles: { core: '1.0.0' },
                apps: {},
            });

            const service1 = MigrationService.getInstance();
            service1.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await service1.init(tmpDir);

            // Bump core version
            await writeVersionFile(tmpDir, {
                herp: '1.0.0',
                bundles: { core: '2.0.0' },
                apps: {},
            });

            (MigrationService as any).instance = undefined;
            const service2 = MigrationService.getInstance();
            service2.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await service2.init(tmpDir);

            // Migration file in _migrations should also be deleted
            const files = await Fs.promises.readdir(Path.join(tmpDir, '_migrations'));
            expect(files).toHaveLength(0);
        });


        it('should clear tracker records on version bump', async () => {
            await writeMigrationFile(
                tmpDir,
                'masterdata/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.1',
                    bundle: 'masterdata',
                    sequence: 1,
                }),
            );

            await writeVersionFile(tmpDir, {
                herp: '1.0.0',
                bundles: { masterdata: '1.0.0' },
                apps: {},
            });

            const service1 = MigrationService.getInstance();
            service1.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await service1.init(tmpDir);

            // Verify applied
            let status = await service1.getStatus();
            expect(status.applied).toHaveLength(1);

            // Bump version
            await writeVersionFile(tmpDir, {
                herp: '1.0.0',
                bundles: { masterdata: '2.0.0' },
                apps: {},
            });

            (MigrationService as any).instance = undefined;
            const service2 = MigrationService.getInstance();
            service2.registerAdapter(createMockAdapter('test', ['ensureEntity']));
            await service2.init(tmpDir);

            // After version bump, tracker records should be cleared too
            status = await service2.getStatus();
            expect(status.applied).toHaveLength(0);
        });
    });


    describe('version bump — two-layer squash', () => {

        it('squashes config-only migrations but preserves data migrations so they never re-run', async () => {
            const configMig = createMigration({
                _mid: 'Migration.b.1', bundle: 'b', sequence: 1, label: 'config',
                operations: [{ action: 'ensureEntity', params: { name: 'e', bundle: 'b' } }],
            });
            const dataMig = createMigration({
                _mid: 'Migration.b.2', bundle: 'b', sequence: 2, label: 'data',
                operations: [{ action: 'script', params: {} }],
            });
            await writeMigrationFile(tmpDir, 'b/migrations/0001__config.migration.yml', configMig);
            await writeMigrationFile(tmpDir, 'b/migrations/0002__data.migration.yml', dataMig);
            await writeVersionFile(tmpDir, { herp: '1.0.0', bundles: { b: '1.0.0' }, apps: {} });

            const service1 = MigrationService.getInstance();
            service1.registerAdapter(createMockAdapter('test', ['ensureEntity', 'script']));
            await service1.init(tmpDir);
            expect((await service1.getStatus()).applied).toHaveLength(2);

            // Bump the bundle version and re-init.
            await writeVersionFile(tmpDir, { herp: '1.0.0', bundles: { b: '1.1.0' }, apps: {} });
            (MigrationService as any).instance = undefined;
            const service2 = MigrationService.getInstance();
            const adapter2 = createMockAdapter('test', ['ensureEntity', 'script']);
            service2.registerAdapter(adapter2);
            await service2.init(tmpDir);

            const configFile = Path.join(tmpDir, 'b', 'migrations', '0001__config.migration.yml');
            const dataFile = Path.join(tmpDir, 'b', 'migrations', '0002__data.migration.yml');

            // config-only migration squashed: file removed AND tracker entry forgotten
            expect(Fs.existsSync(configFile)).toBe(false);
            // data migration preserved: file kept AND still recorded applied (run-once guard)
            expect(Fs.existsSync(dataFile)).toBe(true);
            const appliedMids = (await service2.getStatus()).applied.map((m) => m._mid);
            expect(appliedMids).toContain('Migration.b.2');
            expect(appliedMids).not.toContain('Migration.b.1');

            // and the data migration was NOT re-applied on the bumped init
            expect(adapter2.script as jest.Mock).not.toHaveBeenCalled();
        });
    });
});
