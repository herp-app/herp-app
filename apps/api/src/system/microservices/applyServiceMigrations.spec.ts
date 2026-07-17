import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IServiceMigration } from 'herp-types';
import MigrationService from '../migrations/MigrationService.js';
import ConfigMigrationAdapter from '../migrations/ConfigMigrationAdapter.js';
import { applyServiceMigrations } from './applyServiceMigrations.js';

const BUNDLE_HID = 'Bundle.aaaaaaaaaaaaaaaaaaaaaaaa';
const ADMIN_FIELD_HID = 'Field__string.adminadminadminadmin000000';
const SERVICE = 'shipping.herp.app';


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

function ensureFieldMigration(name: string): IServiceMigration {
    return {
        bundle: 'shipping',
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

        await applyServiceMigrations(SERVICE, [ensureFieldMigration('parcelWidth')]);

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

        await applyServiceMigrations(SERVICE, [ensureFieldMigration('parcelWidth')]);
        await applyServiceMigrations(SERVICE, [ensureFieldMigration('parcelWidth')]);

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
            label: 'Remove missing entity',
            operations: [{ action: 'removeEntity', params: { name: 'ghost', bundle: 'shipping' } }],
        };

        // Must not throw even though the first migration fails
        await expect(
            applyServiceMigrations(SERVICE, [failing, ensureFieldMigration('parcelDepth')]),
        ).resolves.toBeUndefined();

        // The valid migration after the failing one still applied
        const entity = readYaml<any>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
        expect(entity.fields.parcelDepth).toMatch(/^Field__number\.[a-f0-9]{24}$/);
    });


    it('does nothing for an empty or absent payload', async () => {
        await seedBundle(tmpDir, 'shipping');

        await applyServiceMigrations(SERVICE, []);
        await applyServiceMigrations(SERVICE, undefined);

        expect(Fs.existsSync(Path.join(tmpDir, 'shipping', 'migrations'))).toBe(false);
        const status = await MigrationService.getInstance().getStatus();
        expect(status.applied).toHaveLength(0);
    });
});
