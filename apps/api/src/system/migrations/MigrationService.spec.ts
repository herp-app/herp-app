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
import type { MigrationOperationHandler } from './MigrationAdapter.js';
import ConfigMigrationAdapter from './ConfigMigrationAdapter.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import type { ConfigChangeKind, IMigration, MigrationAction } from 'herp-types';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_FILE, FIXTURE_BUNDLE_HID, FIXTURE_BUNDLE_PATH, fixtureHid } from '../../../test/configTree/configTree.js';
import { timelineConfigType } from '../timelines/timeline.configType.js';
import { readTree, renderTree, tempBase, writeTree } from '../../../test/configTree/treeFiles.js';

/**
 * @file Tests of MigrationService against an in-memory Mongo: boot runs (on-demand migrations
 * excepted), applying and creating migrations (config-only ones written only on request), version
 * bookkeeping and status; a migration whose bundle is no config name is refused before its file is
 * written, and so, against a real ConfigMigrationAdapter, is one whose operation names a config file
 * by something that is no config name — a data migration, a config-only one by default and with
 * writeEnsureMigrations on — with nothing written, no migrations folder and no operation before it
 * either, while an operation no config operation implements is its own adapter's. End to end with a
 * real ConfigMigrationAdapter, the built-in timeline is written through the registry's `run` (the
 * adapter has no method named like its actions) by a designer save, a migration file, its replay at
 * boot and an app delivery, to the bytes pinned here (an update's cleared description deletes its
 * key).
 */


/** Forget the singleton, so the next getInstance starts over with no adapters. */
function resetMigrationService(): void {
    Reflect.set(MigrationService, 'instance', undefined);
}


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
        adapter[action] = jest.fn<MigrationOperationHandler>().mockResolvedValue(undefined);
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
        resetMigrationService();
    });

    afterEach(async () => {
        await Fs.promises.rm(tmpDir, { recursive: true, force: true });
        for (const collection of Object.values(Mongoose.connection.collections)) {
            await collection.deleteMany({});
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
            resetMigrationService();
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
            adapter.changeKind = jest.fn<() => Promise<ConfigChangeKind>>().mockResolvedValue('unchanged');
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
            configAdapter.changeKind = jest.fn<() => Promise<ConfigChangeKind>>().mockResolvedValue('update');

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


        // The bundle names the folder the file goes to: one that is no config name could steer it
        // out of the tree. Refused before the file or anything else is written, so no operation runs.
        it.each(['../../escaped', 'sub/probe', 'sub\\probe', '.hidden'])('refuses a migration whose bundle %j is no config name before writing its file', async (bundle) => {
            const tree = Path.join(tmpDir, 'tree');
            await Fs.promises.mkdir(tree);
            const app = MigrationService.getInstance();
            const adapter = createMockAdapter('test', ['addField']);
            app.registerAdapter(adapter);
            await app.init(tree);

            await expect(app.createAndApplyMigration(
                bundle,
                'user',
                'Add field',
                [{ action: 'addField', params: { entity: 'test', name: 'x', fieldType: 'string' } }],
            )).rejects.toThrow(`Migration "Add field" refused: bundle ${JSON.stringify(bundle)} is no config name`);

            expect((adapter as unknown as { addField: jest.Mock }).addField).not.toHaveBeenCalled();
            expect(await Fs.promises.readdir(tmpDir, { recursive: true })).toEqual(['tree']);
            expect((await app.getStatus()).applied).toHaveLength(0);
        });


        // What an operation names a config file by is checked before the file too, by the params the
        // config adapter itself checks (configNameParamsOf). Refused by the adapter alone, the file
        // would already lie in a new migrations folder: taken back out on the refusal, the folder left
        // behind, and after a crash in between a migration that fails every boot. No operation runs,
        // a valid one before the refused one neither.
        describe('a migration whose operation names a config file by something that is no config name', () => {
            const ENTITY_HID = fixtureHid('Entity', 'entity');
            const WEIGHT_HID = fixtureHid('Field__string', 'field');
            const WIDTH_HID = fixtureHid('Field__string', 'widthField');
            const FIXTURE_BUNDLE_PARAMS = { bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID };
            const RENAME: IMigration['operations'] = [
                { action: 'renameField', params: { entity: 'parcel', from: 'weight', to: '../../../x', ...FIXTURE_BUNDLE_PARAMS } },
            ];
            const DOCK: IMigration['operations'] = [
                { action: 'ensureField', params: { _hid: WIDTH_HID, name: 'width', label: 'Width', fieldType: 'string', ...FIXTURE_BUNDLE_PARAMS } },
                { action: 'ensureFieldInEntity', params: { entity: 'parcel', key: '../../../x', field: WIDTH_HID, ...FIXTURE_BUNDLE_PARAMS } },
            ];

            /** A booted service with a real config adapter on a tree below tmpDir. The tree holds the fixture bundle, its parcel and the parcel's weight. */
            async function bootTree(): Promise<MigrationService> {
                const tree = Path.join(tmpDir, 'tree');
                await writeTree(tree, {
                    [FIXTURE_BUNDLE_PATH]: FIXTURE_BUNDLE_FILE,
                    [`${FIXTURE_BUNDLE}/entities/parcel.entity.yml`]: yaml.dump({ _hid: ENTITY_HID, type: 'entity', bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel', fields: { weight: WEIGHT_HID } }),
                    [`${FIXTURE_BUNDLE}/fields/weight.field.yml`]: yaml.dump({ _hid: WEIGHT_HID, type: 'field', bundle: FIXTURE_BUNDLE_HID, name: 'weight', label: 'Weight', fieldType: 'string' }),
                });
                const app = MigrationService.getInstance();
                app.registerAdapter(new ConfigMigrationAdapter(tree));
                await app.init(tree);
                return app;
            }

            it.each([
                ['a data migration', RENAME, undefined, 'renameField to "../../../x"'],
                ['a config-only migration', DOCK, undefined, 'ensureFieldInEntity key "../../../x"'],
                ['a config-only migration with writeEnsureMigrations on', DOCK, 'on', 'ensureFieldInEntity key "../../../x"'],
            ])('%s is refused before anything is written, its file and folder included', async (_kind, operations, writeEnsureMigrations, refused) => {
                nconf.set('configurationManagement:writeEnsureMigrations', writeEnsureMigrations);
                try {
                    const app = await bootTree();
                    const before = await readTree(tmpDir);
                    const folders = await Fs.promises.readdir(tmpDir, { recursive: true });

                    await expect(app.createAndApplyMigration(FIXTURE_BUNDLE, 'user', 'Change parcel', operations))
                        .rejects.toThrow(`Migration "Change parcel" refused: ${refused} is no config name: it becomes part of a file path`);

                    expect(await Fs.promises.readdir(tmpDir, { recursive: true })).toEqual(folders);
                    expect(await readTree(tmpDir)).toEqual(before);
                    expect((await app.getStatus()).applied).toHaveLength(0);
                } finally {
                    nconf.set('configurationManagement:writeEnsureMigrations', undefined);
                }
            });

            it('leaves an operation no config operation implements to its own adapter', async () => {
                const app = MigrationService.getInstance();
                const adapter = createMockAdapter('mongodb', ['databaseScript']);
                app.registerAdapter(adapter);
                await app.init(tmpDir);

                const migration = await app.createAndApplyMigration(FIXTURE_BUNDLE, 'user', 'Fix prices', [
                    { action: 'databaseScript', params: { name: 'fix/prices', bundle: '../legacy', scriptPath: '../scripts/fixPrices.js' } },
                ]);

                expect(migration?._mid).toBe('Migration.safety.1');
                expect((adapter as unknown as { databaseScript: jest.Mock }).databaseScript).toHaveBeenCalled();
                expect(await Fs.promises.readdir(Path.join(tmpDir, FIXTURE_BUNDLE, 'migrations'))).toEqual(['0001__fix-prices.migration.yml']);
            });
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
            resetMigrationService();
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
            resetMigrationService();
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

            resetMigrationService();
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

            resetMigrationService();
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

            resetMigrationService();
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
            resetMigrationService();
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


    describe('the built-in timeline, end to end through a real ConfigMigrationAdapter', () => {
        const registry = ConfigTypeRegistry.getInstance();
        const FEED = { name: 'feed', bundle: FIXTURE_BUNDLE };
        const TIMELINE_HID = fixtureHid('Timeline', 'timeline');
        const TARGET = fixtureHid('Entity', 'entity');
        const ACTION = fixtureHid('Menu', 'menu');
        const CREATE: IMigration['operations'] = [{ action: 'ensureTimeline', params: {
            ...FEED, _hid: TIMELINE_HID, label: 'Feed', description: 'Parcel events',
            target: TARGET, sources: { versions: true }, actions: [ACTION],
        } }];
        const UPDATE: IMigration['operations'] = [{ action: 'ensureTimeline', params: {
            ...FEED, label: 'Parcel feed', description: '', sources: { versions: true, comments: true }, actions: [],
        } }];
        const REMOVE: IMigration['operations'] = [{ action: 'removeTimeline', params: FEED }];

        /** The rendered bundle file, which no timeline operation touches. */
        const BUNDLE_FILE = ['== safety/safety.bundle.yml', FIXTURE_BUNDLE_FILE, '=='];

        /** The rendered timeline yml after the update, which cleared its description; `deleted` after the remove too. */
        const timelineFile = (deleted: boolean): Array<string> => [
            '== safety/timelines/feed.timeline.yml',
            `_hid: ${TIMELINE_HID}`, 'type: timeline', `bundle: ${FIXTURE_BUNDLE_HID}`, 'name: feed', 'label: Parcel feed',
            `target: ${TARGET}`, 'sources:', '  versions: true', '  comments: true', 'actions: []', ...(deleted ? ['deleted: true'] : []), '',
            '==',
        ];

        /** The rendered migration file a designer save of `operation` leaves as the `sequence`th. */
        const migrationFile = (sequence: number, operation: Array<string>): Array<string> => [
            `== safety/migrations/000${sequence}__save-timeline.migration.yml`,
            `_mid: Migration.safety.${sequence}`, 'source: user', `sequence: ${sequence}`, 'bundle: safety', 'label: Save timeline', 'operations:',
            ...operation, '',
            '==',
        ];
        const CREATE_OPERATION = [
            '  - action: ensureTimeline', '    params:', '      name: feed', '      bundle: safety', `      _hid: ${TIMELINE_HID}`, '      label: Feed',
            '      description: Parcel events', `      target: ${TARGET}`, '      sources:', '        versions: true', '      actions:', `        - ${ACTION}`,
        ];
        const UPDATE_OPERATION = [
            '  - action: ensureTimeline', '    params:', '      name: feed', '      bundle: safety', '      label: Parcel feed', "      description: ''",
            '      sources:', '        versions: true', '        comments: true', '      actions: []',
        ];
        const REMOVE_OPERATION = ['  - action: removeTimeline', '    params:', '      name: feed', '      bundle: safety'];

        type Work = (service: MigrationService, root: string) => Promise<Array<string>>;

        async function clearCollections(): Promise<void> {
            for (const collection of Object.values(Mongoose.connection.collections)) {
                await collection.deleteMany({});
            }
        }

        /** A service on `root` with a real config adapter, as bootstrap wires it, booted. */
        async function boot(root: string): Promise<MigrationService> {
            resetMigrationService();
            const service = MigrationService.getInstance();
            service.registerAdapter(new ConfigMigrationAdapter(root));
            await service.init(root);
            return service;
        }

        /**
         * Runs `work` on a fresh tree holding the fixture bundle and an empty tracker, the timeline
         * actions taken through the registry. Renders what `work` reports and every file afterwards,
         * and lists how each timeline operation reached the adapter (`run <action>`: the adapter has no
         * method named like it).
         */
        async function render(work: Work): Promise<{ text: string; dispatched: Array<string> }> {
            const root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-migration-svc-registry-'));
            const run = jest.spyOn(ConfigMigrationAdapter.prototype, 'run');
            try {
                expect(registry.get('timeline')).toBe(timelineConfigType);
                const methods: MigrationAdapter = ConfigMigrationAdapter.prototype;
                expect([methods.ensureTimeline, methods.removeTimeline]).toEqual([undefined, undefined]);
                await writeTree(root, { [FIXTURE_BUNDLE_PATH]: FIXTURE_BUNDLE_FILE });
                await clearCollections();
                const report = await work(await boot(root), root);
                return {
                    text: [...report, ...renderTree(await readTree(root), (text) => text.split(root).join('<tree>'))].join('\n'),
                    dispatched: run.mock.calls.map(([action]) => `run ${action}`),
                };
            } finally {
                run.mockRestore();
                await Fs.promises.rm(root, { recursive: true, force: true });
            }
        }

        /** What a designer save classifies and whether it left a migration file. */
        async function save(service: MigrationService, operations: IMigration['operations']): Promise<string> {
            const kinds = await service.executor.classifyOperations(operations);
            const migration = await service.createAndApplyMigration(FIXTURE_BUNDLE, 'user', 'Save timeline', operations);
            return `${operations[0].action} ${kinds.join(',')} → ${migration?._mid ?? 'no migration file'}`;
        }


        // An ensure is config-only and leaves no file by default; a remove is not, and keeps one.
        it('a designer save writes the timeline yml through run, an ensure without a migration file by default', async () => {
            const work: Work = async (service) => [
                await save(service, CREATE),
                await save(service, CREATE),
                await save(service, UPDATE),
                await save(service, REMOVE),
                `applied: ${(await service.getStatus()).applied.length}`,
            ];

            const { text, dispatched } = await render(work);
            expect(text).toBe([
                'ensureTimeline create → no migration file',
                'ensureTimeline unchanged → no migration file',
                'ensureTimeline update → no migration file',
                'removeTimeline update → Migration.safety.1',
                'applied: 1',
                ...migrationFile(1, REMOVE_OPERATION),
                ...BUNDLE_FILE,
                ...timelineFile(true),
            ].join('\n'));
            expect(dispatched).toEqual(['run ensureTimeline', 'run ensureTimeline', 'run removeTimeline']);
        });


        it('with writeEnsureMigrations on, a save leaves its migration file and a boot replays them to the same bytes', async () => {
            nconf.set('configurationManagement:writeEnsureMigrations', 'on');
            try {
                const work: Work = async (service, root) => {
                    const report = [await save(service, CREATE), await save(service, UPDATE), await save(service, REMOVE)];
                    const written = await Fs.promises.readFile(Path.join(root, FIXTURE_BUNDLE, 'timelines', 'feed.timeline.yml'), 'utf-8');

                    // Another instance: no yml of the timeline, nothing applied — the boot replays the three files.
                    await Fs.promises.rm(Path.join(root, FIXTURE_BUNDLE, 'timelines'), { recursive: true });
                    await clearCollections();
                    const rebooted = await boot(root);
                    const replayed = await Fs.promises.readFile(Path.join(root, FIXTURE_BUNDLE, 'timelines', 'feed.timeline.yml'), 'utf-8');
                    report.push(`replayed: ${(await rebooted.getStatus()).applied.map((migration) => migration._mid).join(', ')}`);
                    report.push(`replay wrote the same yml: ${String(replayed === written)}`);
                    return report;
                };

                const { text, dispatched } = await render(work);
                expect(text).toBe([
                    'ensureTimeline create → Migration.safety.1',
                    'ensureTimeline update → Migration.safety.2',
                    'removeTimeline update → Migration.safety.3',
                    'replayed: Migration.safety.1, Migration.safety.2, Migration.safety.3',
                    'replay wrote the same yml: true',
                    ...migrationFile(1, CREATE_OPERATION),
                    ...migrationFile(2, UPDATE_OPERATION),
                    ...migrationFile(3, REMOVE_OPERATION),
                    ...BUNDLE_FILE,
                    ...timelineFile(true),
                ].join('\n'));
                // The saves, then the boot's replay of their three files.
                expect(dispatched).toEqual([
                    'run ensureTimeline', 'run ensureTimeline', 'run removeTimeline', 'run ensureTimeline', 'run ensureTimeline', 'run removeTimeline',
                ]);
            } finally {
                nconf.set('configurationManagement:writeEnsureMigrations', undefined);
            }
        });


        it('an app delivery (applyConfigurationOperations) writes the timeline yml through run and skips what is already there', async () => {
            const work: Work = async (service) => [
                `create applied: ${String(await service.applyConfigurationOperations(CREATE))}`,
                `create again applied: ${String(await service.applyConfigurationOperations(CREATE))}`,
                `update applied: ${String(await service.applyConfigurationOperations(UPDATE))}`,
            ];

            const { text, dispatched } = await render(work);
            expect(text).toBe([
                'create applied: true',
                'create again applied: false',
                'update applied: true',
                ...BUNDLE_FILE,
                ...timelineFile(false),
            ].join('\n'));
            expect(dispatched).toEqual(['run ensureTimeline', 'run ensureTimeline']);
        });


        // A delivery ships every object of its bundle every time. Running all of them because one
        // changed rewrote every yml, and a rewritten yml loses the comments an operator keeps in it.
        it('an app delivery runs only the operations that change something, so an untouched yml keeps its comments', async () => {
            const other = (label: string): IMigration['operations'] => [{ action: 'ensureTimeline', params: {
                name: 'other', bundle: FIXTURE_BUNDLE, _hid: fixtureHid('Timeline', 'timelineSibling'), label, target: TARGET, sources: { versions: true },
            } }];
            const work: Work = async (service, root) => {
                await service.applyConfigurationOperations([...CREATE, ...other('Other')]);
                const file = Path.join(root, FIXTURE_BUNDLE, 'timelines', 'feed.timeline.yml');
                await Fs.promises.writeFile(file, `# kept by hand\n${await Fs.promises.readFile(file, 'utf-8')}`);

                const applied = await service.applyConfigurationOperations([...CREATE, ...other('Other feed')]);
                const feed = await Fs.promises.readFile(file, 'utf-8');
                const changed = await Fs.promises.readFile(Path.join(root, FIXTURE_BUNDLE, 'timelines', 'other.timeline.yml'), 'utf-8');
                return [`applied: ${String(applied)}`, `comment kept: ${String(feed.startsWith('# kept by hand'))}`, `other updated: ${String(changed.includes('label: Other feed'))}`];
            };

            const { text, dispatched } = await render(work);
            expect(text.split('\n').slice(0, 3)).toEqual(['applied: true', 'comment kept: true', 'other updated: true']);
            // Two creates, then only the one timeline that changed.
            expect(dispatched).toEqual(['run ensureTimeline', 'run ensureTimeline', 'run ensureTimeline']);
        });
    });
});
