import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IServiceMigration } from 'herp-types';
import MigrationService from '../migrations/MigrationService.js';
import ConfigMigrationAdapter from '../migrations/ConfigMigrationAdapter.js';
import { applyServiceMigrations, selectMigrations } from './applyServiceMigrations.js';

const BUNDLE_HID = 'Bundle.aaaaaaaaaaaaaaaaaaaaaaaa';
const ADMIN_FIELD_HID = 'Field__string.adminadminadminadmin000000';
const SERVICE = 'shipping.herp.app';
/** The existing cases all describe an update that reaches the migrations' version. */
const UPDATE_RANGE = { from: '1.0.0', to: '1.1.0' };


async function writeYaml(filePath: string, data: unknown) {
    await Fs.promises.mkdir(Path.dirname(filePath), { recursive: true });
    await Fs.promises.writeFile(filePath, yaml.dump(data));
}

function readYaml<T>(filePath: string): T {
    return yaml.load(Fs.readFileSync(filePath, 'utf-8')) as T;
}

async function seedBundle(tmpDir: string, name: string) {
    await writeYaml(Path.join(tmpDir, name, `${name}.bundle.yml`), {
        _hid: BUNDLE_HID, type: 'bundle', name, label: name,
    });
}

async function seedEntity(tmpDir: string, bundleName: string, entityName: string, fields: Record<string, string>) {
    await writeYaml(Path.join(tmpDir, bundleName, `${entityName}.entity.yml`), {
        _hid: 'Entity.bbbbbbbbbbbbbbbbbbbbbbbb', type: 'entity', bundle: BUNDLE_HID,
        name: entityName, label: entityName, fields,
    });
}

function ensureFieldMigration(name: string, version: string = '1.1.0'): IServiceMigration {
    return {
        bundle: 'shipping',
        version,
        label: `Ensure field ${name}`,
        operations: [{
            action: 'ensureField',
            params: { entity: 'parcel', name, bundle: 'shipping', fieldType: 'number', label: name },
        }],
    };
}


describe('applyServiceMigrations', () => {
    let mongoServer: MongoMemoryServer;
    let tmpDir: string;

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
    });

    beforeEach(async () => {
        tmpDir = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-svc-migrations-'));
        (MigrationService as any).instance = undefined;
        const service = MigrationService.getInstance();
        service.registerAdapter(new ConfigMigrationAdapter(tmpDir));
        await service.init(tmpDir);
    });

    afterEach(async () => {
        await Fs.promises.rm(tmpDir, { recursive: true, force: true });
        for (const key in Mongoose.connection.collections) {
            await Mongoose.connection.collections[key].deleteMany({});
        }
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });


    it('merges ensure ops into existing config and writes a tracked migration to the versioned folder', async () => {
        await seedBundle(tmpDir, 'shipping');
        await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

        await applyServiceMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE);

        // MERGE: the admin-added field survives and the ensured field is added
        const entity = readYaml<any>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
        expect(entity.fields.adminNote).toBe(ADMIN_FIELD_HID);
        expect(entity.fields.parcelWidth).toMatch(/^Field__number\.[a-f0-9]{24}$/);

        // LANDED in the versioned config folder as a service-sourced migration
        const migrationsDir = Path.join(tmpDir, 'shipping', 'migrations');
        const files = Fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.migration.yml'));
        expect(files).toHaveLength(1);
        const migration = readYaml<any>(Path.join(migrationsDir, files[0]));
        expect(migration.source).toBe(SERVICE);
        expect(migration.bundle).toBe('shipping');
        expect(migration._mid).toBe('Migration.shipping.1');

        // TRACKED
        const status = await MigrationService.getInstance().getStatus();
        expect(status.applied).toHaveLength(1);
    });


    it('is idempotent — a second identical apply is a no-op', async () => {
        await seedBundle(tmpDir, 'shipping');
        await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

        await applyServiceMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE);
        await applyServiceMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE);

        const files = Fs.readdirSync(Path.join(tmpDir, 'shipping', 'migrations')).filter((f) => f.endsWith('.migration.yml'));
        expect(files).toHaveLength(1);
        const status = await MigrationService.getInstance().getStatus();
        expect(status.applied).toHaveLength(1);
    });


    it('is best-effort — a failing migration is swallowed and later migrations still apply', async () => {
        await seedBundle(tmpDir, 'shipping');
        await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

        const failing: IServiceMigration = {
            bundle: 'shipping',
            version: '1.1.0',
            label: 'Remove missing entity',
            operations: [{ action: 'removeEntity', params: { name: 'ghost', bundle: 'shipping' } }],
        };

        // Must not throw even though the first migration fails
        await expect(
            applyServiceMigrations(SERVICE, [failing, ensureFieldMigration('parcelDepth')], UPDATE_RANGE),
        ).resolves.toBeUndefined();

        // The valid migration after the failing one still applied
        const entity = readYaml<any>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
        expect(entity.fields.parcelDepth).toMatch(/^Field__number\.[a-f0-9]{24}$/);
    });


    it('does nothing for an empty or absent payload', async () => {
        await seedBundle(tmpDir, 'shipping');

        await applyServiceMigrations(SERVICE, [], UPDATE_RANGE);
        await applyServiceMigrations(SERVICE, undefined, UPDATE_RANGE);

        expect(Fs.existsSync(Path.join(tmpDir, 'shipping', 'migrations'))).toBe(false);
        const status = await MigrationService.getInstance().getStatus();
        expect(status.applied).toHaveLength(0);
    });
});


describe('selectMigrations', () => {

    const migration = (version: string, label = version): IServiceMigration => ({
        bundle: 'shipping',
        version,
        label,
        operations: [{ action: 'ensureField', params: { name: label, bundle: 'shipping' } }],
    });

    const ALL = [migration('1.1.0'), migration('1.2.0'), migration('1.3.0'), migration('2.0.0')];
    const labels = (selected: Array<IServiceMigration>) => selected.map((entry) => entry.label);


    // The shipped configuration already is the target state; replaying the history that produced it
    // would at best be redundant and at worst destructive.
    it('applies nothing on a fresh installation', () => {
        expect(selectMigrations(ALL, { to: '2.0.0' })).toEqual([]);
    });


    it('applies only what lies above the installed version', () => {
        expect(labels(selectMigrations(ALL, { from: '1.2.0', to: '1.3.0' }))).toEqual(['1.3.0']);
    });


    it('applies every step of a multi-version jump, in order', () => {
        expect(labels(selectMigrations(ALL, { from: '1.0.0', to: '2.0.0' })))
            .toEqual(['1.1.0', '1.2.0', '1.3.0', '2.0.0']);
    });


    it('treats the boundaries as installed-exclusive and target-inclusive', () => {
        expect(labels(selectMigrations(ALL, { from: '1.1.0', to: '1.3.0' }))).toEqual(['1.2.0', '1.3.0']);
    });


    it('applies nothing when the versions are equal', () => {
        expect(selectMigrations(ALL, { from: '1.3.0', to: '1.3.0' })).toEqual([]);
    });


    // A service is free to carry any version string — an externally hosted one might report "v1".
    it('applies nothing when a version is not comparable', () => {
        expect(selectMigrations(ALL, { from: 'v1', to: '2.0.0' })).toEqual([]);
        expect(selectMigrations(ALL, { from: '1.0.0', to: 'latest' })).toEqual([]);
    });


    // Migrations only run forwards; selecting nothing is the honest answer.
    it('applies nothing on a downgrade', () => {
        expect(selectMigrations(ALL, { from: '2.0.0', to: '1.1.0' })).toEqual([]);
    });


    // The SDK hands them over in filename order, which is how an author sequences several
    // migrations of one version — sorting by version must not disturb that.
    it('keeps the given order within one version', () => {
        const sameVersion = [migration('1.1.0', 'first'), migration('1.1.0', 'second'), migration('1.0.5', 'earlier')];
        expect(labels(selectMigrations(sameVersion, { from: '1.0.0', to: '1.1.0' })))
            .toEqual(['earlier', 'first', 'second']);
    });
});
