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

/**
 * @file Tests of applying an app's shipped migrations against an in-memory Mongo and a temp
 * configuration tree: merge into existing config, version-range selection, retry identity, and that
 * config-only ones are written only when writeEnsureMigrations is on; and the validation of a shipped
 * set, which refuses an action outside the app contract or of no adapter, the system bundle, a
 * workflow runAs, a migration bundle or operation param that is no config name, and targets nothing
 * knows.
 */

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
        _hid: 'Entity.bbbbbbbbbbbbbbbbbbbbbbbb', type: 'entity', bundle: BUNDLE_HID,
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

        await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE);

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

            await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE);
            await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE);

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

        await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE);
        await applyAppMigrations(SERVICE, [ensureFieldMigration('parcelWidth')], UPDATE_RANGE);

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
        await applyAppMigrations(SERVICE, [migration], UPDATE_RANGE);
        expect(await MigrationService.getInstance().tracker.isApplied(appMigrationKey(SERVICE, migration))).toBe(true);

        // Drift: an admin removes the field again. The retried update must not force it back —
        // the migration ran; what the admin did afterwards is the admin's.
        const entityPath = Path.join(tmpDir, 'shipping', 'parcel.entity.yml');
        const entity = readYaml<EntityYaml>(entityPath);
        delete entity.fields.parcelWidth;
        await writeYaml(entityPath, entity);

        await applyAppMigrations(SERVICE, [migration], UPDATE_RANGE);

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

        await expect(applyAppMigrations(SERVICE, [rename], UPDATE_RANGE)).rejects.toThrow();

        // The reason for the failure is fixed (the entity appears), and the retry succeeds.
        await seedEntity(tmpDir, 'shipping', 'ghost', {});
        await applyAppMigrations(SERVICE, [rename], UPDATE_RANGE);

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

        await applyAppMigrations(SERVICE, [rename], UPDATE_RANGE);
        await expect(applyAppMigrations(SERVICE, [rename], UPDATE_RANGE)).resolves.toBeUndefined();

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
            applyAppMigrations(SERVICE, [failing, successor], UPDATE_RANGE),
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

        await expect(applyAppMigrations(SERVICE, [failing], UPDATE_RANGE)).rejects.toThrow();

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

        await applyAppMigrations(SERVICE, [], UPDATE_RANGE);
        await applyAppMigrations(SERVICE, undefined, UPDATE_RANGE);

        expect(Fs.existsSync(Path.join(tmpDir, 'shipping', 'migrations'))).toBe(false);
        const status = await MigrationService.getInstance().getStatus();
        expect(status.applied).toHaveLength(0);
    });


    // The update's whole correctness in one scenario: v1.0 is installed with a field `note`, v1.1
    // ships the entity under `remark` plus the rename migration. Run the way _performUpdate wires
    // it — migrations first, configuration second — the rename still finds the old shape and the
    // ensured state afterwards is a no-op. The other order made the rename fail over its own
    // destination and lose the data move.
    describe('update order — migrations before configuration', () => {
        const NOTE_HID = 'Field__string.aaaabbbbccccddddeeeeffff';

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
                { type: 'entity', _hid: 'Entity.bbbbbbbbbbbbbbbbbbbbbbbb', bundle: BUNDLE_HID, name: 'parcel', label: 'parcel', fields: { remark: NOTE_HID } },
                { type: 'field', _hid: NOTE_HID, bundle: BUNDLE_HID, name: 'remark', label: 'Remark', fieldType: 'string' },
            ];

            await applyAppMigrations(SERVICE, migrations, UPDATE_RANGE);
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
