import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import MigrationLoader from './MigrationLoader.js';
import * as yaml from 'js-yaml';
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


describe('MigrationLoader', () => {
    let tmpDir: string;
    let loader: MigrationLoader;

    beforeEach(async () => {
        tmpDir = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-migration-test-'));
        loader = new MigrationLoader();
    });

    afterEach(async () => {
        await Fs.promises.rm(tmpDir, { recursive: true, force: true });
    });


    async function writeMigration(relativePath: string, migration: IMigration) {
        const fullPath = Path.join(tmpDir, relativePath);
        await Fs.promises.mkdir(Path.dirname(fullPath), { recursive: true });
        await Fs.promises.writeFile(fullPath, yaml.dump(migration));
    }


    describe('loadMigrations', () => {

        it('should find migration files in migrations/ subdirectory', async () => {
            const migration = createMigration();
            await writeMigration('masterdata/migrations/0001__initial.migration.yml', migration);

            const result = await loader.loadMigrations(tmpDir);

            expect(result).toHaveLength(1);
            expect(result[0]._mid).toBe('Migration.testbundle.1');
        });


        it('should find migration files in _migrations/ subdirectory', async () => {
            const migration = createMigration({ _mid: 'Migration.core.1', bundle: 'core' });
            await writeMigration('_migrations/0001__core.migration.yml', migration);

            const result = await loader.loadMigrations(tmpDir);

            expect(result).toHaveLength(1);
            expect(result[0].bundle).toBe('core');
        });


        it('should find migrations in multiple bundles', async () => {
            await writeMigration(
                'masterdata/migrations/0001__init.migration.yml',
                createMigration({ _mid: 'Migration.masterdata.1', bundle: 'masterdata' }),
            );
            await writeMigration(
                'shipping/migrations/0001__init.migration.yml',
                createMigration({ _mid: 'Migration.shipping.1', bundle: 'shipping' }),
            );

            const result = await loader.loadMigrations(tmpDir);

            expect(result).toHaveLength(2);
            const bundles = result.map((m) => m.bundle);
            expect(bundles).toContain('masterdata');
            expect(bundles).toContain('shipping');
        });


        it('should ignore non-migration yml files', async () => {
            await writeMigration(
                'masterdata/migrations/0001__init.migration.yml',
                createMigration(),
            );
            // Write a non-migration yml in the same directory
            const nonMigrationPath = Path.join(tmpDir, 'masterdata/migrations/something.yml');
            await Fs.promises.writeFile(nonMigrationPath, yaml.dump({ type: 'entity', name: 'test' }));

            const result = await loader.loadMigrations(tmpDir);

            expect(result).toHaveLength(1);
        });


        it('should ignore yml files outside of migrations directories', async () => {
            const entityPath = Path.join(tmpDir, 'masterdata/customers/customers.entity.yml');
            await Fs.promises.mkdir(Path.dirname(entityPath), { recursive: true });
            await Fs.promises.writeFile(entityPath, yaml.dump({ type: 'entity', name: 'customers' }));

            const result = await loader.loadMigrations(tmpDir);

            expect(result).toHaveLength(0);
        });


        it('should return empty array for non-existent directory', async () => {
            const result = await loader.loadMigrations('/non/existent/path');

            expect(result).toHaveLength(0);
        });


        it('should skip invalid migration files', async () => {
            // Invalid: missing required fields
            const invalidPath = Path.join(tmpDir, 'masterdata/migrations/0001__bad.migration.yml');
            await Fs.promises.mkdir(Path.dirname(invalidPath), { recursive: true });
            await Fs.promises.writeFile(invalidPath, yaml.dump({ foo: 'bar' }));

            // Valid migration in a different bundle (to avoid sequence gap)
            await writeMigration(
                'shipping/migrations/0001__good.migration.yml',
                createMigration({ _mid: 'Migration.shipping.1', bundle: 'shipping', sequence: 1 }),
            );

            const result = await loader.loadMigrations(tmpDir);

            expect(result).toHaveLength(1);
            expect(result[0]._mid).toBe('Migration.shipping.1');
        });


        it('should skip migrations with empty operations', async () => {
            const invalidPath = Path.join(tmpDir, 'masterdata/migrations/0001__empty.migration.yml');
            await Fs.promises.mkdir(Path.dirname(invalidPath), { recursive: true });
            await Fs.promises.writeFile(invalidPath, yaml.dump({
                _mid: 'Migration.masterdata.1',
                source: 'test',
                sequence: 1,
                bundle: 'masterdata',
                label: 'Empty',
                operations: [],
            }));

            const result = await loader.loadMigrations(tmpDir);

            expect(result).toHaveLength(0);
        });


        it('should skip migrations with operations missing params', async () => {
            const invalidPath = Path.join(tmpDir, 'masterdata/migrations/0001__noparam.migration.yml');
            await Fs.promises.mkdir(Path.dirname(invalidPath), { recursive: true });
            await Fs.promises.writeFile(invalidPath, yaml.dump({
                _mid: 'Migration.masterdata.1',
                source: 'test',
                sequence: 1,
                bundle: 'masterdata',
                label: 'No params',
                operations: [{ action: 'addField' }],
            }));

            const result = await loader.loadMigrations(tmpDir);

            expect(result).toHaveLength(0);
        });
    });


    describe('sorting', () => {

        it('should sort migrations by sequence within the same bundle', async () => {
            await writeMigration(
                'masterdata/migrations/0002__second.migration.yml',
                createMigration({ _mid: 'Migration.masterdata.2', bundle: 'masterdata', sequence: 2 }),
            );
            await writeMigration(
                'masterdata/migrations/0001__first.migration.yml',
                createMigration({ _mid: 'Migration.masterdata.1', bundle: 'masterdata', sequence: 1 }),
            );

            const result = await loader.loadMigrations(tmpDir);

            expect(result[0].sequence).toBe(1);
            expect(result[1].sequence).toBe(2);
        });


        it('should respect cross-bundle dependencies via requires', async () => {
            // shipping/0001 requires masterdata sequence >= 1
            await writeMigration(
                'shipping/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.shipping.1',
                    bundle: 'shipping',
                    sequence: 1,
                    requires: { masterdata: 1 },
                }),
            );
            await writeMigration(
                'masterdata/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.1',
                    bundle: 'masterdata',
                    sequence: 1,
                }),
            );

            const result = await loader.loadMigrations(tmpDir);

            expect(result[0]._mid).toBe('Migration.masterdata.1');
            expect(result[1]._mid).toBe('Migration.shipping.1');
        });


        it('should handle complex dependency chains', async () => {
            // core/1 → masterdata/1 (requires core:1) → shipping/1 (requires masterdata:1)
            await writeMigration(
                'shipping/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.shipping.1',
                    bundle: 'shipping',
                    sequence: 1,
                    requires: { masterdata: 1 },
                }),
            );
            await writeMigration(
                'masterdata/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.masterdata.1',
                    bundle: 'masterdata',
                    sequence: 1,
                    requires: { core: 1 },
                }),
            );
            await writeMigration(
                '_migrations/0001__core.migration.yml',
                createMigration({
                    _mid: 'Migration.core.1',
                    bundle: 'core',
                    sequence: 1,
                }),
            );

            const result = await loader.loadMigrations(tmpDir);

            expect(result[0]._mid).toBe('Migration.core.1');
            expect(result[1]._mid).toBe('Migration.masterdata.1');
            expect(result[2]._mid).toBe('Migration.shipping.1');
        });


        it('should throw on circular dependencies', async () => {
            await writeMigration(
                'bundleA/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.bundleA.1',
                    bundle: 'bundleA',
                    sequence: 1,
                    requires: { bundleB: 1 },
                }),
            );
            await writeMigration(
                'bundleB/migrations/0001__init.migration.yml',
                createMigration({
                    _mid: 'Migration.bundleB.1',
                    bundle: 'bundleB',
                    sequence: 1,
                    requires: { bundleA: 1 },
                }),
            );

            await expect(loader.loadMigrations(tmpDir)).rejects.toThrow(
                /Circular or unresolvable migration dependencies/,
            );
        });
    });
});
