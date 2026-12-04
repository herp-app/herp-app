import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import Mongoose from 'mongoose';
import nconf from 'nconf';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IAppMigration } from 'herp-types';
import { fieldTypeOf, hidPattern } from 'herp-types';
import MigrationService from '../../migrations/MigrationService.js';
import ConfigMigrationAdapter from '../../migrations/ConfigMigrationAdapter.js';
import { applyAppMigrations, selectMigrations, appMigrationKey, validateAppMigrations } from './applyAppMigrations.js';
import { applyAppConfigurations } from './applyAppConfigurations.js';
import AppError from '../AppError.js';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import type { IValues } from '../../fields/BaseCollection.js';

/**
 * @file Tests of applying an app's shipped migrations against an in-memory Mongo and a temp
 * configuration tree: merge into existing config, version-range selection, retry identity, and that
 * config-only ones are written only when writeEnsureMigrations is on; and the validation of a shipped
 * set, which refuses an action outside the app contract or of no adapter, the system bundle, a
 * workflow runAs, a feature param of any value, a migration bundle or operation param that is no
 * config name, and targets nothing knows. Also the migrations of a feature: the
 * validation refuses ensureFeature and removeFeature and a `feature` that is no feature of the
 * package in the migration's bundle (a bundle the package does not ship is named by the instance),
 * the run gates them by the features whose migrations may run, which every caller names, and marks
 * the ones it leaves out once no migration failed, and the tracked identity covers `feature`. The
 * migrations of a feature whose objects did not all arrive skip an operation whose target is
 * missing. A feature with all its objects and the core still fail on one.
 */

const BUNDLE_HID = 'Bundle.aaaaaaaaaaaaaaaaaaaaaaaa';
const ADMIN_FIELD_HID = 'Field__string.adminadminadminadmin000000';
/** The entity parcel of the bundle shipping, and its field note: one hid each in every row. */
const PARCEL_HID = 'Entity.bbbbbbbbbbbbbbbbbbbbbbbb';
const NOTE_HID = 'Field__string.aaaabbbbccccddddeeeeffff';
const SERVICE = 'shipping.herp.app';
/** A feature of the bundle shipping, and a bundle and a feature of another bundle. */
const FEATURE_HID = 'Feature.6b0ea98035edb0b9cce64534';
const OTHER_BUNDLE_HID = 'Bundle.6b0ea9801b90f70abdf18071';
const OTHER_FEATURE_HID = 'Feature.6b0ea981a515bc174ca9f9d4';
/** The documents of a package that delivers the feature tracking in shipping and billing in other. */
const FEATURE_PACKAGE = [
    { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' },
    { type: 'feature', _hid: FEATURE_HID, bundle: BUNDLE_HID, name: 'tracking', label: 'Tracking' },
    { type: 'bundle', _hid: OTHER_BUNDLE_HID, name: 'other', label: 'Other' },
    { type: 'feature', _hid: OTHER_FEATURE_HID, bundle: OTHER_BUNDLE_HID, name: 'billing', label: 'Billing' },
    { type: 'entity', _hid: PARCEL_HID, bundle: BUNDLE_HID, name: 'parcel', label: 'Parcel', fields: {} },
];
/** The existing cases all describe an update that reaches the migrations' version. */
const UPDATE_RANGE = { from: '1.0.0', to: '1.1.0' };
/** A run that runs the migrations of no feature: the core alone. */
const CORE_ONLY = { runFeatures: new Set<string>() };


async function writeYaml(filePath: string, data: unknown) {
    await Fs.promises.mkdir(Path.dirname(filePath), { recursive: true });
    await Fs.promises.writeFile(filePath, yaml.dump(data));
}

function readYaml<T>(filePath: string): T {
    return yaml.load(Fs.readFileSync(filePath, 'utf-8')) as T;
}

interface EntityYaml { name?: string; fields: Record<string, string>; }
interface FieldYaml { name: string; label?: string; }
interface MigrationYaml { _mid: string; source: string; bundle: string; }

async function seedBundle(tmpDir: string, name: string) {
    await writeYaml(Path.join(tmpDir, name, `${name}.bundle.yml`), {
        _hid: BUNDLE_HID, type: 'bundle', name, label: name,
    });
}

async function seedEntity(tmpDir: string, bundleName: string, entityName: string, fields: Record<string, string>) {
    await writeYaml(Path.join(tmpDir, bundleName, `${entityName}.entity.yml`), {
        _hid: PARCEL_HID, type: 'entity', bundle: BUNDLE_HID,
        name: entityName, label: entityName, fields,
    });
}

function ensureFieldMigration(name: string, version: string = '1.1.0'): IAppMigration {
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


describe('applyAppMigrations', () => {
    let mongoServer: MongoMemoryServer;
    let tmpDir: string;

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
    });

    beforeEach(async () => {
        tmpDir = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-svc-migrations-'));
        (MigrationService as unknown as { instance?: MigrationService }).instance = undefined;
        const app = MigrationService.getInstance();
        app.registerAdapter(new ConfigMigrationAdapter(tmpDir));
        await app.init(tmpDir);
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


    it('merges ensure ops into existing config without writing a migration file by default', async () => {
        await seedBundle(tmpDir, 'shipping');
        await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

        await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE, undefined, CORE_ONLY);

        // MERGE: the admin-added field survives and the ensured field is added
        const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
        expect(entity.fields.adminNote).toBe(ADMIN_FIELD_HID);
        expect(entity.fields.parcelWidth).toMatch(hidPattern(fieldTypeOf('number')));

        // Config-only: the ymls already hold it, so no file — only the identity the retry skips by
        expect(Fs.existsSync(Path.join(tmpDir, 'shipping', 'migrations'))).toBe(false);
        const status = await MigrationService.getInstance().getStatus();
        expect(status.applied.filter((entry) => entry._mid.startsWith('Migration.'))).toHaveLength(0);
        expect(status.applied.filter((entry) => entry._mid.startsWith('AppMigration.'))).toHaveLength(1);
    });


    it('writes a tracked migration to the versioned folder when writeEnsureMigrations is on', async () => {
        nconf.set('configurationManagement:writeEnsureMigrations', true);
        try {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

            await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE, undefined, CORE_ONLY);
            await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE, undefined, CORE_ONLY);

            // LANDED once in the versioned config folder as an app-sourced migration
            const migrationsDir = Path.join(tmpDir, 'shipping', 'migrations');
            const files = Fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.migration.yml'));
            expect(files).toHaveLength(1);
            const migration = readYaml<MigrationYaml>(Path.join(migrationsDir, files[0]));
            expect(migration.source).toBe(SERVICE);
            expect(migration.bundle).toBe('shipping');
            expect(migration._mid).toBe('Migration.shipping.1');

            // TRACKED — the file's own mid, plus the stable AppMigration identity the retry skips by
            const status = await MigrationService.getInstance().getStatus();
            expect(status.applied.filter((entry) => entry._mid.startsWith('Migration.'))).toHaveLength(1);
            expect(status.applied.filter((entry) => entry._mid.startsWith('AppMigration.'))).toHaveLength(1);
        } finally {
            nconf.set('configurationManagement:writeEnsureMigrations', undefined);
        }
    });


    it('is idempotent — a second identical apply is a no-op', async () => {
        await seedBundle(tmpDir, 'shipping');
        await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

        await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE, undefined, CORE_ONLY);
        await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE, undefined, CORE_ONLY);

        const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
        expect(Object.keys(entity.fields)).toEqual(['adminNote', 'parcelWidth']);
        const status = await MigrationService.getInstance().getStatus();
        expect(status.applied.filter((entry) => entry._mid.startsWith('AppMigration.'))).toHaveLength(1);
    });


    // The stronger half of retryability: each shipped migration is tracked under a stable,
    // content-addressed identity, so a retried update skips it even when the state itself could be
    // re-applied — the tracker, not the state, says whether it happened.
    it('never applies the same shipped migration twice, even when the state drifted back', async () => {
        await seedBundle(tmpDir, 'shipping');
        await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

        const migration = ensureFieldMigration('parcelWidth');
        await applyAppMigrations(SERVICE, [migration], UPDATE_RANGE, undefined, CORE_ONLY);
        expect(await MigrationService.getInstance().tracker.isApplied(appMigrationKey(SERVICE, migration))).toBe(true);

        // Drift: an admin removes the field again. The retried update must not force it back —
        // the migration ran; what the admin did afterwards is the admin's.
        const entityPath = Path.join(tmpDir, 'shipping', 'parcel.entity.yml');
        const entity = readYaml<EntityYaml>(entityPath);
        delete entity.fields.parcelWidth;
        await writeYaml(entityPath, entity);

        await applyAppMigrations(SERVICE, [migration], UPDATE_RANGE, undefined, CORE_ONLY);

        expect(readYaml<EntityYaml>(entityPath).fields.parcelWidth).toBeUndefined();
    });


    // A migration that failed is deliberately NOT marked applied: the retry executes it again.
    it('keeps a failed migration retryable', async () => {
        await seedBundle(tmpDir, 'shipping');

        const rename: IAppMigration = {
            bundle: 'shipping',
            version: '1.1.0',
            label: 'Rename ghost',
            operations: [{ action: 'renameEntity', params: { from: 'ghost', to: 'phantom', bundle: 'shipping' } }],
        };

        await expect(applyAppMigrations(SERVICE, [rename], UPDATE_RANGE, undefined, CORE_ONLY)).rejects.toThrow();

        // The reason for the failure is fixed (the entity appears), and the retry succeeds.
        await seedEntity(tmpDir, 'shipping', 'ghost', {});
        await applyAppMigrations(SERVICE, [rename], UPDATE_RANGE, undefined, CORE_ONLY);

        expect(readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'ghost.entity.yml')).name).toBe('phantom');
    });


    // The retry the aggregate error promises: an update fails AFTER the migrations step (permissions,
    // swap), installedVersion stays put, the operator retries — and every already-applied instruction
    // migration must skip instead of throwing over its own success.
    it('retries a rename migration that already ran as a no-op', async () => {
        await seedBundle(tmpDir, 'shipping');
        await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

        const rename: IAppMigration = {
            bundle: 'shipping',
            version: '1.1.0',
            label: 'Rename parcel',
            operations: [{ action: 'renameEntity', params: { from: 'parcel', to: 'shipment', bundle: 'shipping' } }],
        };

        await applyAppMigrations(SERVICE, [rename], UPDATE_RANGE, undefined, CORE_ONLY);
        await expect(applyAppMigrations(SERVICE, [rename], UPDATE_RANGE, undefined, CORE_ONLY)).resolves.toBeUndefined();

        // Only the first run wrote a migration — the retry was recognised as already done.
        const files = Fs.readdirSync(Path.join(tmpDir, 'shipping', 'migrations')).filter((f) => f.endsWith('.migration.yml'));
        expect(files).toHaveLength(1);
    });


    // Migrations are an ordered history: the first failure stops the run, and everything behind it
    // stays unexecuted and unmarked — a retry then replays the tail in order. Marking a successor
    // applied while its predecessor is missing would put the history out of order for good.
    it('stops at the first failed migration and leaves its successors unexecuted', async () => {
        await seedBundle(tmpDir, 'shipping');
        await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

        // Rename with neither source nor target present: genuinely broken, reliably fails.
        // (A remove of a missing entity is a tolerated no-op by design — end state reached.)
        const failing: IAppMigration = {
            bundle: 'shipping',
            version: '1.1.0',
            label: 'Rename missing entity',
            operations: [{ action: 'renameEntity', params: { from: 'ghost', to: 'phantom', bundle: 'shipping' } }],
        };
        const successor = ensureFieldMigration('parcelDepth');

        await expect(
            applyAppMigrations(SERVICE, [failing, successor], UPDATE_RANGE, undefined, CORE_ONLY),
        ).rejects.toThrow(/Rename missing entity.*1 later migration\(s\) were not attempted/s);

        const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
        expect(entity.fields.parcelDepth).toBeUndefined();
        expect(await MigrationService.getInstance().tracker.isApplied(appMigrationKey(SERVICE, successor))).toBe(false);
    });


    // A failed migration must leave no file behind: it was saved before executing, and left on disk
    // it would be re-offered at every boot, fail again, and wedge the whole startup.
    it('takes the migration file of a failed migration back out', async () => {
        await seedBundle(tmpDir, 'shipping');
        await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

        const failing: IAppMigration = {
            bundle: 'shipping',
            version: '1.1.0',
            label: 'Rename missing entity',
            operations: [{ action: 'renameEntity', params: { from: 'ghost', to: 'phantom', bundle: 'shipping' } }],
        };

        await expect(applyAppMigrations(SERVICE, [failing], UPDATE_RANGE, undefined, CORE_ONLY)).rejects.toThrow();

        const migrationsDir = Path.join(tmpDir, 'shipping', 'migrations');
        const files = Fs.existsSync(migrationsDir)
            ? Fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.migration.yml'))
            : [];
        expect(files).toHaveLength(0);

        // Nothing pending either — a later boot must not retry what the update already reported.
        const status = await MigrationService.getInstance().getStatus();
        expect(status.pending).toHaveLength(0);
    });


    it('does nothing for an empty or absent payload', async () => {
        await seedBundle(tmpDir, 'shipping');

        await applyAppMigrations(SERVICE, [], UPDATE_RANGE, undefined, CORE_ONLY);
        await applyAppMigrations(SERVICE, undefined, UPDATE_RANGE, undefined, CORE_ONLY);

        expect(Fs.existsSync(Path.join(tmpDir, 'shipping', 'migrations'))).toBe(false);
        const status = await MigrationService.getInstance().getStatus();
        expect(status.applied).toHaveLength(0);
    });


    // A feature's migrations run only where the feature is installed. The run gets the
    // features whose migrations may run. A migration it leaves out is marked, so a retry after the
    // feature got installed in the same run never runs it on documents already in their new shape.
    describe('the migrations of a feature', () => {
        const ofTracking = (name: string): IAppMigration => ({ ...ensureFieldMigration(name), label: `Tracking ${name}`, feature: FEATURE_HID });

        it('leaves out the migration of a feature that may not run, and marks it', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });
            const core = ensureFieldMigration('parcelWidth');
            const tracking = ofTracking('trackingCode');

            await applyAppMigrations(SERVICE, [core, tracking], UPDATE_RANGE, undefined, { runFeatures: new Set() });

            const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
            expect(Object.keys(entity.fields)).toEqual(['adminNote', 'parcelWidth']);
            const tracker = MigrationService.getInstance().tracker;
            expect(await tracker.isApplied(appMigrationKey(SERVICE, core))).toBe(true);
            expect(await tracker.isApplied(appMigrationKey(SERVICE, tracking))).toBe(true);
        });

        it('runs the migration of a feature that may run', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

            await applyAppMigrations(SERVICE, [ofTracking('trackingCode')], UPDATE_RANGE, undefined, { runFeatures: new Set([FEATURE_HID]) });

            const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
            expect(Object.keys(entity.fields)).toEqual(['adminNote', 'trackingCode']);
        });

        // The retry of a half-applied update: attempt 1 left the feature out and then wrote its yml.
        // The retry finds the feature installed, and still skips the migration it marked.
        it('skips a marked migration on the retry, when the feature is installed by then', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });
            const tracking = ofTracking('trackingCode');

            await applyAppMigrations(SERVICE, [tracking], UPDATE_RANGE, undefined, { runFeatures: new Set() });
            await applyAppMigrations(SERVICE, [tracking], UPDATE_RANGE, undefined, { runFeatures: new Set([FEATURE_HID]) });

            const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
            expect(Object.keys(entity.fields)).toEqual(['adminNote']);
        });

        // A run that names no features runs the core alone.
        it('runs only the core when the run names no features', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

            await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth'), ofTracking('trackingCode')], UPDATE_RANGE, undefined, CORE_ONLY);

            const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
            expect(Object.keys(entity.fields)).toEqual(['adminNote', 'parcelWidth']);
        });

        // Every caller says which features run: a left-out set would mark every feature
        // migration as applied without a word.
        it('takes no call without the features that run', () => {
            // @ts-expect-error runFeatures is required.
            const call = (): Promise<void> => applyAppMigrations(SERVICE, [], UPDATE_RANGE);
            expect(typeof call).toBe('function');
        });

        // A run whose migration step fails marks nothing it left out: the retry decides again
        // from the tree, and a feature installed by then runs its migration.
        it('marks no migration it left out when a later migration fails', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });
            const tracking = ofTracking('trackingCode');
            const failing: IAppMigration = {
                bundle: 'shipping',
                version: '1.1.0',
                label: 'Rename missing entity',
                operations: [{ action: 'renameEntity', params: { from: 'ghost', to: 'phantom', bundle: 'shipping' } }],
            };

            await expect(applyAppMigrations(SERVICE, [tracking, failing], UPDATE_RANGE, undefined, CORE_ONLY)).rejects.toThrow(/Rename missing entity/);
            expect(await MigrationService.getInstance().tracker.isApplied(appMigrationKey(SERVICE, tracking))).toBe(false);

            await seedEntity(tmpDir, 'shipping', 'ghost', {});
            await applyAppMigrations(SERVICE, [tracking, failing], UPDATE_RANGE, undefined, { runFeatures: new Set([FEATURE_HID]) });

            const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
            expect(Object.keys(entity.fields)).toEqual(['adminNote', 'trackingCode']);
        });
    });


    // A feature whose objects did not all arrive (an activation that stopped halfway, or a feature
    // adopted from only some of its objects on the instance) runs its migrations, but an operation
    // whose target is missing is skipped: the delivery brings that object in its new shape. A
    // complete feature and the core stay strict.
    describe('the migrations of a feature whose objects did not all arrive', () => {
        const ofTracking = (label: string, operations: IAppMigration['operations']): IAppMigration => ({
            bundle: 'shipping', version: '1.1.0', label, operations, feature: FEATURE_HID,
        });
        const renameMissingField = ofTracking('Rename trackingCode', [
            { action: 'renameField', params: { entity: 'parcel', bundle: 'shipping', from: 'trackingCode', to: 'trackingNumber' } },
        ]);
        const INCOMPLETE = { runFeatures: new Set([FEATURE_HID]), incompleteFeatures: new Set([FEATURE_HID]) };

        it('skips every operation whose target is missing, runs the rest and marks the migration', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });
            const migration = ofTracking('Missing targets', [
                { action: 'renameField', params: { entity: 'parcel', bundle: 'shipping', from: 'trackingCode', to: 'trackingNumber' } },
                { action: 'changeFieldType', params: { entity: 'parcel', bundle: 'shipping', name: 'trackingCode', from: 'string', to: 'number' } },
                { action: 'removeField', params: { entity: 'shipment', bundle: 'shipping', name: 'trackingCode' } },
                { action: 'renameEntity', params: { from: 'shipment', to: 'consignment', bundle: 'shipping' } },
                { action: 'ensureFieldInEntity', params: { entity: 'parcel', bundle: 'shipping', key: 'trackingCode', field: 'Field__string.6b0eccc30bb1dfafe2b8fdcc' } },
                { action: 'ensureField', params: { entity: 'parcel', name: 'trackingNote', bundle: 'shipping', fieldType: 'string', label: 'Note' } },
            ]);

            await applyAppMigrations(SERVICE, [migration], UPDATE_RANGE, undefined, INCOMPLETE);

            const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
            expect(Object.keys(entity.fields)).toEqual(['adminNote', 'trackingNote']);
            expect(await MigrationService.getInstance().tracker.isApplied(appMigrationKey(SERVICE, migration))).toBe(true);
        });

        it('still renames a target that is there', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID, trackingCode: 'Field__string.6b0eccc30bb1dfafe2b8fdcc' });

            await applyAppMigrations(SERVICE, [renameMissingField], UPDATE_RANGE, undefined, INCOMPLETE);

            const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
            expect(Object.keys(entity.fields)).toEqual(['adminNote', 'trackingNumber']);
        });

        it('fails on a missing target when the feature has all its objects', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });

            await expect(applyAppMigrations(SERVICE, [renameMissingField], UPDATE_RANGE, undefined, { runFeatures: new Set([FEATURE_HID]) }))
                .rejects.toThrow(/Field "trackingCode" not found on entity "parcel"/);
        });

        it('fails on a missing target of a core migration in the same run', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { adminNote: ADMIN_FIELD_HID });
            const core: IAppMigration = {
                bundle: 'shipping',
                version: '1.1.0',
                label: 'Rename missing entity',
                operations: [{ action: 'renameEntity', params: { from: 'ghost', to: 'phantom', bundle: 'shipping' } }],
            };

            await expect(applyAppMigrations(SERVICE, [renameMissingField, core], UPDATE_RANGE, undefined, INCOMPLETE))
                .rejects.toThrow(/Rename missing entity.*Entity "ghost" not found/s);
        });
    });


    // The update's whole correctness in one scenario: v1.0 is installed with a field `note`, v1.1
    // ships the entity under `remark` plus the rename migration. Run the way _performUpdate wires
    // it — migrations first, configuration second — the rename still finds the old shape and the
    // ensured state afterwards is a no-op. The other order made the rename fail over its own
    // destination and lose the data move.
    describe('update order — migrations before configuration', () => {
        it('a rename migration finds the old shape, and the ensured state then matches', async () => {
            await seedBundle(tmpDir, 'shipping');
            await seedEntity(tmpDir, 'shipping', 'parcel', { note: NOTE_HID });
            await writeYaml(Path.join(tmpDir, 'shipping', 'note.field.yml'), {
                _hid: NOTE_HID, type: 'field', bundle: BUNDLE_HID, name: 'note', label: 'Note', fieldType: 'string',
            });

            const migrations: Array<IAppMigration> = [{
                bundle: 'shipping',
                version: '1.1.0',
                label: 'Rename note to remark',
                operations: [{ action: 'renameField', params: { entity: 'parcel', from: 'note', to: 'remark', bundle: 'shipping' } }],
            }];
            const configurations = [
                { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'shipping' },
                { type: 'entity', _hid: PARCEL_HID, bundle: BUNDLE_HID, name: 'parcel', label: 'parcel', fields: { remark: NOTE_HID } },
                { type: 'field', _hid: NOTE_HID, bundle: BUNDLE_HID, name: 'remark', label: 'Remark', fieldType: 'string' },
            ];

            await applyAppMigrations(SERVICE, migrations, UPDATE_RANGE, undefined, CORE_ONLY);
            await applyAppConfigurations({ name: SERVICE, bundle: BUNDLE_HID }, configurations);

            const entity = readYaml<EntityYaml>(Path.join(tmpDir, 'shipping', 'parcel.entity.yml'));
            expect(entity.fields.remark).toBe(NOTE_HID);
            expect(entity.fields.note).toBeUndefined();
            // One field, once — not the shipped one docked next to a stranded old one.
            expect(Object.values(entity.fields).filter((hid) => hid === NOTE_HID)).toHaveLength(1);

            const field = readYaml<FieldYaml>(Path.join(tmpDir, 'shipping', 'note.field.yml'));
            expect(field.name).toBe('remark');
        });
    });


    describe('validateAppMigrations', () => {

        const withOperation = (action: string): IAppMigration => ({
            bundle: 'shipping',
            version: '1.1.0',
            label: `Uses ${action}`,
            operations: [{ action: action as IAppMigration['operations'][number]['action'], params: { bundle: 'shipping', entity: 'parcel', name: 'x' } }],
        });


        it('accepts the operations an app legitimately ships', async () => {
            await expect(validateAppMigrations([
                withOperation('ensureField'),
                withOperation('setDefault'),
                withOperation('renameField'),
            ])).resolves.toBeUndefined();
        });


        // `script`/`databaseScript` run arbitrary pipelines or modules against any collection —
        // no review can make that legible, so an app does not get to ship them.
        it('refuses the unrestricted escape hatches', async () => {
            await expect(validateAppMigrations([withOperation('script')]))
                .rejects.toBeInstanceOf(AppError);
            await expect(validateAppMigrations([withOperation('databaseScript')]))
                .rejects.toThrow(/not an operation an app may ship/);
        });


        // A typo'd action would otherwise sail through review and be reported "done" without
        // anything having happened — the author must hear about it at the validation gate.
        it('refuses an action no registered adapter implements', async () => {
            await expect(validateAppMigrations([withOperation('ensureFeild')]))
                .rejects.toThrow(/no adapter implements "ensureFeild"/);
        });


        // The gate runs at install time too, where nothing is selected — the whole shipped set has
        // to hold, not just the migrations this range would run.
        it('names every problem across all shipped migrations at once', async () => {
            await expect(validateAppMigrations([withOperation('script'), withOperation('ensureFeild')]))
                .rejects.toThrow(/script.*\|.*ensureFeild/s);
        });


        // The system bundle is the core's own configuration and data. Shared bundles stay open —
        // this line is the unambiguous one.
        it('refuses operations that target the system bundle', async () => {
            const migration: IAppMigration = {
                bundle: 'system',
                version: '1.1.0',
                label: 'Core tamper',
                operations: [{ action: 'ensureField', params: { bundle: 'system', entity: 'users', name: 'backdoor' } }],
            };

            await expect(validateAppMigrations([migration])).rejects.toThrow(/system bundle/);
        });


        // A migration is only another road to the yml key the configuration check refuses: runAs
        // names a user of this installation, which only the operator picks.
        it('refuses an ensureWorkflow that carries runAs', async () => {
            const migration: IAppMigration = {
                bundle: 'shipping',
                version: '1.1.0',
                label: 'Nightly as someone',
                operations: [{
                    action: 'ensureWorkflow',
                    params: { bundle: 'shipping', name: 'workflowNightly', label: 'Nightly', runAs: 'Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa' },
                }],
            };

            await expect(validateAppMigrations([migration])).rejects.toThrow(/"ensureWorkflow" carries runAs/);
        });


        // What a document belongs to is said by the delivered configuration. It runs after the
        // migrations and sets or clears the key as the owner. On an update the feature a migration
        // names may not be in the tree yet, and the writer would refuse the create halfway.
        describe('a feature param', () => {
            const FEATURE_HID = 'Feature.6b0c9dc4af1ef5ae44d841aa';
            const ensureMenu = (params: Record<string, unknown>): IAppMigration => ({
                bundle: 'shipping',
                version: '1.1.0',
                label: 'Ships a menu',
                operations: [{ action: 'ensureMenu', params: { bundle: 'shipping', name: 'extra', label: 'Extra', ...params } }],
            });
            const refusal = 'The shipped migrations cannot be applied: Ships a menu (1.1.0): "ensureMenu" carries feature, which no app migration may ship — '
                + 'the delivered configuration says what a document belongs to';

            it.each([
                { title: 'a Feature hid', feature: FEATURE_HID },
                { title: 'a name', feature: 'tracking' },
                { title: 'null', feature: null },
                { title: 'an empty text', feature: '' },
            ])('is refused when it holds $title', async ({ feature }) => {
                await expect(validateAppMigrations([ensureMenu({ feature })])).rejects.toThrow(refusal);
            });

            // The menu of the row also has a name that is no config name. The feature line is its
            // only line, so the whole message is compared.
            it('is refused on a field operation too, one line per operation', async () => {
                const migration: IAppMigration = {
                    bundle: 'shipping',
                    version: '1.2.0',
                    label: 'Adds size',
                    operations: [
                        { action: 'addField', params: { bundle: 'shipping', entity: 'parcel', name: 'size', fieldType: 'number', feature: FEATURE_HID } },
                        { action: 'ensureField', params: { bundle: 'shipping', name: 'weight', fieldType: 'number', label: 'Weight' } },
                        { action: 'ensureMenu', params: { bundle: 'shipping', name: '../../x', label: 'Extra', feature: FEATURE_HID } },
                        { action: 'ensureView', params: { bundle: 'shipping', name: 'parcels', label: 'Parcels', feature: FEATURE_HID } },
                    ],
                };

                await expect(validateAppMigrations([migration])).rejects.toHaveProperty(
                    'message',
                    'The shipped migrations cannot be applied: '
                    + 'Adds size (1.2.0): "addField" carries feature, which no app migration may ship — the delivered configuration says what a document belongs to'
                    + ' | Adds size (1.2.0): "ensureMenu" carries feature, which no app migration may ship — the delivered configuration says what a document belongs to'
                    + ' | Adds size (1.2.0): "ensureView" carries feature, which no app migration may ship — the delivered configuration says what a document belongs to',
                );
            });

            it('passes an operation without the key, as before', async () => {
                await expect(validateAppMigrations([ensureMenu({})])).resolves.toBeUndefined();
            });
        });


        // A feature is installed by the selection of a run, never by a migration. The
        // registered type of the operation says it, so every operation that writes a feature yml is
        // refused, whatever params it carries.
        it.each(['ensureFeature', 'removeFeature'])('refuses %s, which writes a feature yml', async (action) => {
            const migration: IAppMigration = {
                bundle: 'shipping',
                version: '1.1.0',
                label: 'Installs tracking',
                operations: [{ action: action as IAppMigration['operations'][number]['action'], params: { bundle: 'shipping', name: 'tracking', label: 'Tracking' } }],
            };

            await expect(validateAppMigrations([migration])).rejects.toThrow(
                `The shipped migrations cannot be applied: Installs tracking (1.1.0): "${action}" writes a feature — a feature is installed by the selection only`,
            );
        });


        // The feature a migration belongs to is a feature yml of the package, in the
        // bundle the migration runs in.
        describe('the feature of a migration', () => {
            const ofFeature = (feature: string, bundle = 'shipping'): IAppMigration => ({
                bundle,
                version: '1.1.0',
                label: 'Tracking note',
                feature,
                operations: [{ action: 'setDefault', params: { bundle, entity: 'parcel', name: 'note', default: '-' } }],
            });
            const delivered = [...FEATURE_PACKAGE, { type: 'field', _hid: NOTE_HID, bundle: BUNDLE_HID, name: 'note', fieldType: 'string', label: 'Note' }];

            it('accepts a feature of the package in the bundle of the migration', async () => {
                await expect(validateAppMigrations([ofFeature(FEATURE_HID)], delivered)).resolves.toBeUndefined();
            });

            it('refuses a feature the package does not deliver', async () => {
                const unknown = 'Feature.6b0ea98180a35e4758b810a6';
                await expect(validateAppMigrations([ofFeature(unknown)], delivered)).rejects.toThrow(
                    `The shipped migrations cannot be applied: Tracking note (1.1.0): feature ${unknown} is no feature this package delivers`,
                );
            });

            it('refuses a feature of another bundle', async () => {
                await expect(validateAppMigrations([ofFeature(OTHER_FEATURE_HID)], delivered)).rejects.toThrow(
                    `The shipped migrations cannot be applied: Tracking note (1.1.0): feature "billing" belongs to bundle "other", not to "shipping" — a migration runs in the bundle of its feature`,
                );
            });

            // A package may ship a feature without the yml of its bundle, when the bundle already
            // lies on the instance. The name of the bundle then comes from the instance.
            describe('of a bundle the package does not ship', () => {
                const withoutBundle = delivered.filter((configuration) => configuration.type !== 'bundle');
                const shippingOnInstance = [{ type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' }];
                const seedInstanceBundles = (bundles: Array<IValues>) => jest
                    .spyOn(ConfigurationService.getInstance(), 'getConfigurationsByType')
                    .mockImplementation(async (type: string) => (type === 'bundle' ? bundles : []));

                afterEach(() => {
                    jest.restoreAllMocks();
                });

                it('resolves the bundle on the instance', async () => {
                    seedInstanceBundles(shippingOnInstance);
                    await expect(validateAppMigrations([ofFeature(FEATURE_HID)], withoutBundle)).resolves.toBeUndefined();
                });

                it('refuses the feature when the instance does not know the bundle either', async () => {
                    seedInstanceBundles([]);
                    await expect(validateAppMigrations([ofFeature(FEATURE_HID)], withoutBundle)).rejects.toThrow(
                        `The shipped migrations cannot be applied: Tracking note (1.1.0): feature "tracking" belongs to bundle "unknown", not to "shipping" — a migration runs in the bundle of its feature`,
                    );
                });
            });

            it.each([
                { title: 'a feature name', feature: 'tracking' },
                { title: 'the hid of another type', feature: 'Form.6b0ed2186c7cc35bedfa332c' },
                { title: 'an empty text', feature: '' },
            ])('refuses $title, also without the package', async ({ feature }) => {
                const refusal = `The shipped migrations cannot be applied: Tracking note (1.1.0): feature "${feature}" is no Feature hid`;
                await expect(validateAppMigrations([ofFeature(feature)], delivered)).rejects.toThrow(refusal);
                await expect(validateAppMigrations([ofFeature(feature)])).rejects.toThrow(refusal);
            });
        });


        // What would name a config file — the migration's bundle, a document's name, a rename target,
        // a docked key — is checked before the installation's first write, not by the write itself.
        it('refuses a migration bundle or an operation param that is no config name, and only those', async () => {
            const view = (name: string, bundle = 'shipping'): IAppMigration => ({
                bundle, version: '1.1.0', label: 'Ships a view',
                operations: [{ action: 'ensureView', params: { bundle, name, label: 'Parcels' } }],
            });
            const rename: IAppMigration = {
                bundle: 'shipping', version: '1.1.0', label: 'Renames weight',
                operations: [{ action: 'renameField', params: { bundle: 'shipping', entity: 'parcel', from: 'weight', to: '../../x' } }],
            };

            await expect(validateAppMigrations([view('parcels_list'), withOperation('renameField')])).resolves.toBeUndefined();
            await expect(validateAppMigrations([view('../../x')])).rejects.toThrow(
                'The shipped migrations cannot be applied: Ships a view (1.1.0): "ensureView" name "../../x" is no config name',
            );
            await expect(validateAppMigrations([rename])).rejects.toThrow(/"renameField" to "\.\.\/\.\.\/x" is no config name/);
            await expect(validateAppMigrations([view('parcels', 'a/b')])).rejects.toThrow(
                /Ships a view \(1\.1\.0\): bundle "a\/b" is no config name.*\| Ships a view \(1\.1\.0\): "ensureView" bundle "a\/b" is no config name/s,
            );
        });


        // With the delivery in hand, targets become checkable: an operation referencing an entity
        // or a setDefault field that neither exists nor arrives in the package would wedge the
        // update at apply time (or write a bogus key onto every document) — refused here instead.
        it('refuses targets that neither exist nor are delivered, and accepts delivered ones', async () => {
            const backfill: IAppMigration = {
                bundle: 'shipping',
                version: '1.1.0',
                label: 'Backfill active',
                operations: [{ action: 'setDefault', params: { bundle: 'shipping', entity: 'carrier', name: 'active', default: false } }],
            };
            const delivered = [
                { type: 'entity', name: 'carrier', fields: { active: 'Field__boolean.aaaaaaaaaaaaaaaaaaaaaaaa' } },
            ];

            await expect(validateAppMigrations([backfill], delivered)).resolves.toBeUndefined();
            await expect(validateAppMigrations([backfill], [])).rejects.toThrow(/entity "carrier", which neither exists nor is delivered/);

            const typo: IAppMigration = {
                ...backfill,
                operations: [{ action: 'setDefault', params: { bundle: 'shipping', entity: 'carrier', name: 'actvie', default: false } }],
            };
            await expect(validateAppMigrations([typo], delivered)).rejects.toThrow(/field "actvie", which neither exists nor is delivered/);
        });
    });
});


describe('selectMigrations', () => {

    const migration = (version: string, label = version): IAppMigration => ({
        bundle: 'shipping',
        version,
        label,
        operations: [{ action: 'ensureField', params: { name: label, bundle: 'shipping' } }],
    });

    const ALL = [migration('1.1.0'), migration('1.2.0'), migration('1.3.0'), migration('2.0.0')];
    const labels = (selected: Array<IAppMigration>) => selected.map((entry) => entry.label);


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


    // An app is free to carry any version string — an externally hosted one might report "v1".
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


// The identity covers the feature of a migration. A migration without one keeps the
// key it always had, so the tracker of an installed app still knows what already ran.
describe('appMigrationKey', () => {
    const migration: IAppMigration = {
        bundle: 'shipping',
        version: '1.1.0',
        label: 'Ensure field parcelWidth',
        operations: [{ action: 'ensureField', params: { entity: 'parcel', name: 'parcelWidth', bundle: 'shipping', fieldType: 'number', label: 'parcelWidth' } }],
    };

    it('keeps the key of a migration without a feature', () => {
        expect(appMigrationKey(SERVICE, migration)).toBe('AppMigration.shipping.herp.app.1.1.0.2d01cd6dcd3b');
        expect(appMigrationKey(SERVICE, { ...migration, feature: undefined })).toBe(appMigrationKey(SERVICE, migration));
    });

    it('gives the migration of a feature its own key', () => {
        expect(appMigrationKey(SERVICE, { ...migration, feature: FEATURE_HID })).not.toBe(appMigrationKey(SERVICE, migration));
        expect(appMigrationKey(SERVICE, { ...migration, feature: FEATURE_HID })).not.toBe(appMigrationKey(SERVICE, { ...migration, feature: OTHER_FEATURE_HID }));
    });
});
