import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import ConfigMigrationAdapter from '../../migrations/ConfigMigrationAdapter.js';
import MigrationExecutor from '../../migrations/MigrationExecutor.js';
import MigrationTracker from '../../migrations/MigrationTracker.js';
import { appConfigurationChanges } from './appConfigurationChanges.js';

/**
 * @file Tests what an update changes on this instance. The question an operator asks of an update: not "what does this package contain" but "what does
 * it do to my instance". An app ships its bundle as state, so on the second install almost
 * nothing in it is a change — and a review that cannot say which is no review at all.
 *
 * Written against real config files, because that is what the detectors read.
 */
describe('appConfigurationChanges', () => {

    const BUNDLE_HID = 'Bundle.60225c7f7b6d3248e45a5f00';
    const ENTITY_HID = 'Entity.111111111111111111111111';
    const CARRIER_HID = 'Field__string.222222222222222222222222';
    const ACTIVE_HID = 'Field__boolean.333333333333333333333333';
    const FORM_HID = 'Form.444444444444444444444444';

    let tmpDir: string;
    let executor: MigrationExecutor;

    /** What version 1.0.0 of the app ships: a bundle, an entity with one field, and a form. */
    const shipped = (extra: Array<Record<string, unknown>> = [], entityFields: Record<string, string> = {}) => ([
        { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' },
        {
            type: 'entity', _hid: ENTITY_HID, bundle: BUNDLE_HID, name: 'carrier', label: 'Carrier',
            fields: { name: CARRIER_HID, ...entityFields },
        },
        { type: 'field', _hid: CARRIER_HID, bundle: BUNDLE_HID, name: 'name', fieldType: 'string', label: 'Name' },
        { type: 'form', _hid: FORM_HID, bundle: BUNDLE_HID, name: 'carrierForm', label: 'Carrier', entity: 'carrier' },
        ...extra,
    ]);

    /** Write a config object into the tree the detectors read from. */
    const onDisk = (folder: string, name: string, data: Record<string, unknown>): void => {
        const directory = Path.join(tmpDir, 'shipping', folder);
        Fs.mkdirSync(directory, { recursive: true });
        Fs.writeFileSync(Path.join(directory, `${name}.yml`), yaml.dump(data));
    };

    /** Verdict per config object, keyed by hid, for readable assertions. */
    const verdicts = async (configurations: Array<Record<string, unknown>>): Promise<Record<string, string>> => {
        const changes = await appConfigurationChanges(configurations as never, executor);
        return Object.fromEntries(changes.map((change) => [change.hid, change.kind]));
    };


    beforeEach(() => {
        tmpDir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'herp-changes-'));

        // Only classification is exercised, and that never touches the tracker — so the executor is
        // built here rather than taken from the app, which would want a database for its
        // migration history.
        executor = new MigrationExecutor(new MigrationTracker());
        executor.registerAdapter(new ConfigMigrationAdapter(tmpDir));
    });

    afterEach(() => {
        Fs.rmSync(tmpDir, { recursive: true, force: true });
    });


    // A first install: nothing of the app is here yet.
    it('reports everything as a create on an empty instance', async () => {
        expect(await verdicts(shipped())).toEqual({
            [BUNDLE_HID]: 'create',
            [ENTITY_HID]: 'create',
            [CARRIER_HID]: 'create',
            [FORM_HID]: 'create',
        });
    });


    // The case the whole thing exists for: a package that is already installed, unchanged.
    it('reports nothing at all when the instance already says this', async () => {
        onDisk('', 'shipping.bundle', { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' });
        onDisk('entities', 'carrier.entity', {
            type: 'entity', _hid: ENTITY_HID, bundle: BUNDLE_HID, name: 'carrier', label: 'Carrier',
            fields: { name: CARRIER_HID },
        });
        onDisk('fields', 'name.field', {
            type: 'field', _hid: CARRIER_HID, bundle: BUNDLE_HID, name: 'name', fieldType: 'string', label: 'Name',
        });
        onDisk('forms', 'carrierForm.form', {
            type: 'form', _hid: FORM_HID, bundle: BUNDLE_HID, name: 'carrierForm', label: 'Carrier', entity: 'carrier',
        });

        expect(await verdicts(shipped())).toEqual({
            [BUNDLE_HID]: 'unchanged',
            [ENTITY_HID]: 'unchanged',
            [CARRIER_HID]: 'unchanged',
            [FORM_HID]: 'unchanged',
        });
    });


    // An update that adds one field: two objects move, everything else stands still. This is the
    // difference between a review an operator can read and a list of the whole package.
    it('names the two objects a one-field update touches', async () => {
        onDisk('', 'shipping.bundle', { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' });
        onDisk('entities', 'carrier.entity', {
            type: 'entity', _hid: ENTITY_HID, bundle: BUNDLE_HID, name: 'carrier', label: 'Carrier',
            fields: { name: CARRIER_HID },
        });
        onDisk('fields', 'name.field', {
            type: 'field', _hid: CARRIER_HID, bundle: BUNDLE_HID, name: 'name', fieldType: 'string', label: 'Name',
        });
        onDisk('forms', 'carrierForm.form', {
            type: 'form', _hid: FORM_HID, bundle: BUNDLE_HID, name: 'carrierForm', label: 'Carrier', entity: 'carrier',
        });

        const withActive = shipped(
            [{ type: 'field', _hid: ACTIVE_HID, bundle: BUNDLE_HID, name: 'active', fieldType: 'boolean', label: 'Active' }],
            { active: ACTIVE_HID },
        );

        expect(await verdicts(withActive)).toEqual({
            [BUNDLE_HID]: 'unchanged',
            // The new field is new; the entity that now lists it changed but was not created.
            [ACTIVE_HID]: 'create',
            [ENTITY_HID]: 'update',
            [CARRIER_HID]: 'unchanged',
            [FORM_HID]: 'unchanged',
        });
    });


    it('reports an update for a form whose layout changed', async () => {
        onDisk('', 'shipping.bundle', { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' });
        onDisk('forms', 'carrierForm.form', {
            type: 'form', _hid: FORM_HID, bundle: BUNDLE_HID, name: 'carrierForm', label: 'Carrier',
            entity: 'carrier', layouts: [{ type: 'main', fields: ['name'] }],
        });

        const changed = [
            { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' },
            {
                type: 'form', _hid: FORM_HID, bundle: BUNDLE_HID, name: 'carrierForm', label: 'Carrier',
                entity: 'carrier', layouts: [{ type: 'main', fields: ['name', 'active'] }],
            },
        ];

        expect((await verdicts(changed))[FORM_HID]).toBe('update');
    });
});
