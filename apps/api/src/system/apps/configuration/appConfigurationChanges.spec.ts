import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import ConfigMigrationAdapter from '../../migrations/ConfigMigrationAdapter.js';
import MigrationExecutor from '../../migrations/MigrationExecutor.js';
import MigrationTracker from '../../migrations/MigrationTracker.js';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import { appConfigurationChanges } from './appConfigurationChanges.js';
import type { ServiceConfiguration } from './appConfigurationGroups.js';
import { FIXTURE_FEATURE_HID, fixtureHid } from '../../../../test/configTree/configTree.js';

/**
 * @file Tests what an update changes on this instance. The question an operator asks of an update: not "what does this package contain" but "what does
 * it do to my instance". An app ships its bundle as state, so on the second install almost
 * nothing in it is a change — and a review that cannot say which is no review at all.
 *
 * Written against real config files, because that is what the detectors read. What the app delivers
 * into a bundle of another party is reported as a dock: never as created, an update while its
 * entries are missing, unchanged once they are there.
 *
 * Per unit: the answer is one entry per delivered document. A feature's dock into an object of
 * the core is answered apart from the core's own document of that hid, and so is each unit's dock
 * into one foreign object. A document of a feature names it, a document of the core names none.
 */
describe('appConfigurationChanges', () => {

    const BUNDLE_HID = 'Bundle.60225c7f7b6d3248e45a5f00';
    const ENTITY_HID = 'Entity.111111111111111111111111';
    const CARRIER_HID = 'Field__string.222222222222222222222222';
    const ACTIVE_HID = 'Field__boolean.333333333333333333333333';
    const FORM_HID = 'Form.444444444444444444444444';
    // Two features of the app and a form of the first, fixture hids made with herp-cli.
    const TRACKING = FIXTURE_FEATURE_HID;
    const BILLING = fixtureHid('Feature', 'featureSibling');
    const TRACKING_FORM_HID = fixtureHid('Form', 'formSibling');

    /** The yml of a feature of the app. */
    const featureYml = (hid: string, name: string): Record<string, unknown> => ({ type: 'feature', _hid: hid, bundle: BUNDLE_HID, name, label: name });

    /** Documents as the service takes them: each one names its type, as a shipped yml does. */
    const asShipped = (documents: Array<Record<string, unknown>>): Array<ServiceConfiguration> => documents.map(({ type, name, ...rest }) => (
        name === undefined ? { ...rest, type: String(type) } : { ...rest, type: String(type), name: String(name) }
    ));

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
        const changes = await appConfigurationChanges(configurations as never, BUNDLE_HID, executor);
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


    // ordermanagement docks its price field into masterdata's product and places it in its form.
    describe('a dock into the bundle of another party', () => {
        const MD_HID = 'Bundle.b00000000000000000000001';
        const PRODUCT_HID = 'Entity.b00000000000000000000010';
        const PRODUCT_FORM_HID = 'Form.b00000000000000000000030';
        const LAYOUT = 'Layout.b00000000000000000000040';
        const slot = (slotId: string, field: string): Record<string, unknown> => ({ slotId, element: { field: { fieldReference: field } } });

        const masterdata = (folder: string, name: string, data: Record<string, unknown>): void => {
            const directory = Path.join(tmpDir, 'masterdata', folder);
            Fs.mkdirSync(directory, { recursive: true });
            Fs.writeFileSync(Path.join(directory, `${name}.yml`), yaml.dump(data));
        };

        const delivered = (): Array<Record<string, unknown>> => [
            ...shipped(),
            { type: 'entity', _hid: PRODUCT_HID, bundle: MD_HID, name: 'product', fields: { carrier: CARRIER_HID } },
            { type: 'form', _hid: PRODUCT_FORM_HID, bundle: MD_HID, name: 'productForm', layouts: [{ layout: LAYOUT, slots: [slot('extra', CARRIER_HID)] }] },
        ];

        beforeEach(() => {
            jest.spyOn(ConfigurationService.getInstance(), 'getConfigurationsByType').mockResolvedValue([
                { _hid: MD_HID, type: 'bundle', name: 'masterdata', label: 'Masterdata' },
            ] as never);
            masterdata('', 'masterdata.bundle', { type: 'bundle', _hid: MD_HID, name: 'masterdata', label: 'Masterdata' });
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it('is an update while its entries are missing, and never a create', async () => {
            masterdata('entities', 'product.entity', { type: 'entity', _hid: PRODUCT_HID, bundle: MD_HID, name: 'product', label: 'Product', fields: {} });
            masterdata('forms', 'productForm.form', { type: 'form', _hid: PRODUCT_FORM_HID, bundle: MD_HID, name: 'productForm', label: 'Product', layouts: [{ layout: LAYOUT, slots: [] }] });

            const changes = await appConfigurationChanges(delivered() as never, BUNDLE_HID, executor);
            expect(changes.filter((change) => change.dock)).toEqual([
                { hid: PRODUCT_HID, kind: 'update', dock: true },
                { hid: PRODUCT_FORM_HID, kind: 'update', dock: true },
            ]);
            // The app's own objects are no docks.
            expect(changes.find((change) => change.hid === ENTITY_HID)).toEqual({ hid: ENTITY_HID, kind: 'create' });
        });

        it('is unchanged once its entries are there, whatever else the owner or the instance has', async () => {
            masterdata('entities', 'product.entity', { type: 'entity', _hid: PRODUCT_HID, bundle: MD_HID, name: 'product', label: 'Product', fields: { title: 'Field__string.b00000000000000000000020', carrier: CARRIER_HID } });
            masterdata('forms', 'productForm.form', {
                type: 'form', _hid: PRODUCT_FORM_HID, bundle: MD_HID, name: 'productForm', label: 'Product',
                layouts: [{ layout: LAYOUT, slots: [slot('top', 'Field__string.b00000000000000000000020'), slot('extra', CARRIER_HID)] }],
            });

            const changes = await appConfigurationChanges(delivered() as never, BUNDLE_HID, executor);
            expect(changes.filter((change) => change.dock)).toEqual([
                { hid: PRODUCT_HID, kind: 'unchanged', dock: true },
                { hid: PRODUCT_FORM_HID, kind: 'unchanged', dock: true },
            ]);
        });

        // The link of a field into an entity concerns the field too, also when the
        // link is a dock into another bundle and the field is the app's own.
        it('names an installed own field an update when a dock links it into a foreign entity', async () => {
            onDisk('', 'shipping.bundle', { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' });
            onDisk('fields', 'name.field', { type: 'field', _hid: CARRIER_HID, bundle: BUNDLE_HID, name: 'name', fieldType: 'string', label: 'Name' });
            masterdata('entities', 'product.entity', { type: 'entity', _hid: PRODUCT_HID, bundle: MD_HID, name: 'product', label: 'Product', fields: {} });
            const configurations = [
                { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' },
                { type: 'field', _hid: CARRIER_HID, bundle: BUNDLE_HID, name: 'name', fieldType: 'string', label: 'Name' },
                { type: 'entity', _hid: PRODUCT_HID, bundle: MD_HID, name: 'product', fields: { carrier: CARRIER_HID } },
            ];

            expect(await appConfigurationChanges(asShipped(configurations), BUNDLE_HID, executor)).toEqual([
                { hid: BUNDLE_HID, kind: 'unchanged' },
                { hid: CARRIER_HID, kind: 'update' },
                { hid: PRODUCT_HID, kind: 'update', dock: true },
            ]);
        });

        // Two features of the app place into masterdata's form. One placement is there, the other is
        // not: each dock gets its own answer.
        it('answers each unit\'s dock into one foreign object on its own, naming its feature', async () => {
            masterdata('forms', 'productForm.form', {
                type: 'form', _hid: PRODUCT_FORM_HID, bundle: MD_HID, name: 'productForm', label: 'Product',
                layouts: [{ layout: LAYOUT, slots: [slot('tracked', CARRIER_HID)] }],
            });
            const placementOf = (feature: string, slotId: string): Record<string, unknown> => ({
                type: 'form', _hid: PRODUCT_FORM_HID, bundle: MD_HID, name: 'productForm', feature, layouts: [{ layout: LAYOUT, slots: [slot(slotId, CARRIER_HID)] }],
            });
            const configurations = [
                ...shipped([featureYml(TRACKING, 'tracking'), featureYml(BILLING, 'billing')]),
                placementOf(TRACKING, 'tracked'),
                placementOf(BILLING, 'billed'),
            ];

            const changes = await appConfigurationChanges(asShipped(configurations), BUNDLE_HID, executor);

            expect(changes.slice(-2)).toEqual([
                { hid: PRODUCT_FORM_HID, kind: 'unchanged', dock: true, feature: TRACKING },
                { hid: PRODUCT_FORM_HID, kind: 'update', dock: true, feature: BILLING },
            ]);
        });
    });

    // A feature of the app docks into an object of the core of its own bundle: the core delivers the
    // object, the feature adds to it. The answer is per document: changes[i] describes configurations[i].
    describe('a dock of a feature into an object of the core', () => {
        // Made with herp-cli hid.
        const LAYOUT = 'Layout.6b0eb156d9061f0d80c0c882';
        const slot = (slotId: string, field: string): Record<string, unknown> => ({ slotId, element: { field: { fieldReference: field } } });

        /** The app as installed: bundle, entity carrier with its field name, and the form, with one empty layout. */
        const installed = (): void => {
            onDisk('', 'shipping.bundle', { type: 'bundle', _hid: BUNDLE_HID, name: 'shipping', label: 'Shipping' });
            onDisk('entities', 'carrier.entity', {
                type: 'entity', _hid: ENTITY_HID, bundle: BUNDLE_HID, name: 'carrier', label: 'Carrier', fields: { name: CARRIER_HID },
            });
            onDisk('fields', 'name.field', { type: 'field', _hid: CARRIER_HID, bundle: BUNDLE_HID, name: 'name', fieldType: 'string', label: 'Name' });
            onDisk('forms', 'carrierForm.form', {
                type: 'form', _hid: FORM_HID, bundle: BUNDLE_HID, name: 'carrierForm', label: 'Carrier', entity: 'carrier', layouts: [{ layout: LAYOUT, slots: [] }],
            });
        };

        /** Version 1.0.0 as installed, the form with its empty layout. */
        const core = (): Array<Record<string, unknown>> => shipped().map((document) => (
            document._hid === FORM_HID ? { ...document, layouts: [{ layout: LAYOUT, slots: [] }] } : document
        ));

        it('answers the core form unchanged and the feature\'s placement into it as an update of a dock', async () => {
            installed();
            const configurations = [
                ...core(),
                featureYml(TRACKING, 'tracking'),
                { type: 'form', _hid: FORM_HID, bundle: BUNDLE_HID, name: 'carrierForm', feature: TRACKING, layouts: [{ layout: LAYOUT, slots: [slot('tracked', CARRIER_HID)] }] },
            ];

            const changes = await appConfigurationChanges(asShipped(configurations), BUNDLE_HID, executor);

            expect(changes).toEqual([
                { hid: BUNDLE_HID, kind: 'unchanged' },
                { hid: ENTITY_HID, kind: 'unchanged' },
                { hid: CARRIER_HID, kind: 'unchanged' },
                { hid: FORM_HID, kind: 'unchanged' },
                { hid: TRACKING, kind: 'create', feature: TRACKING },
                { hid: FORM_HID, kind: 'update', dock: true, feature: TRACKING },
            ]);
        });

        it('answers the core entity unchanged and the feature\'s field docked into it as an update of a dock', async () => {
            installed();
            const configurations = [
                ...core(),
                featureYml(TRACKING, 'tracking'),
                { type: 'field', _hid: ACTIVE_HID, bundle: BUNDLE_HID, feature: TRACKING, name: 'active', fieldType: 'boolean', label: 'Active' },
                { type: 'entity', _hid: ENTITY_HID, bundle: BUNDLE_HID, name: 'carrier', feature: TRACKING, fields: { active: ACTIVE_HID } },
            ];

            const changes = await appConfigurationChanges(asShipped(configurations), BUNDLE_HID, executor);

            expect(changes.slice(1, 4)).toEqual([
                { hid: ENTITY_HID, kind: 'unchanged' },
                { hid: CARRIER_HID, kind: 'unchanged' },
                { hid: FORM_HID, kind: 'unchanged' },
            ]);
            expect(changes.slice(-2)).toEqual([
                { hid: ACTIVE_HID, kind: 'create', feature: TRACKING },
                { hid: ENTITY_HID, kind: 'update', dock: true, feature: TRACKING },
            ]);
        });

        it('answers by the whole package when the delivered documents are a selection of it', async () => {
            installed();
            // Tracking owns a form that billing places into. A run delivers billing, not tracking.
            const trackingForm = { type: 'form', _hid: TRACKING_FORM_HID, bundle: BUNDLE_HID, feature: TRACKING, name: 'trackingForm', label: 'Tracking', entity: 'carrier', layouts: [{ layout: LAYOUT, slots: [] }] };
            const placement = { type: 'form', _hid: TRACKING_FORM_HID, bundle: BUNDLE_HID, feature: BILLING, name: 'trackingForm', layouts: [{ layout: LAYOUT, slots: [slot('billed', CARRIER_HID)] }] };
            const { feature: _feature, ...storedForm } = trackingForm;
            onDisk('forms', 'trackingForm.form', storedForm);
            const whole = asShipped([...core(), featureYml(TRACKING, 'tracking'), trackingForm, featureYml(BILLING, 'billing'), placement]);
            // The selection leaves out tracking's yml and its own form, and keeps billing's placement.
            const selected = whole.filter((document) => document._hid !== TRACKING && !(document._hid === TRACKING_FORM_HID && document.feature === TRACKING));

            const changes = await appConfigurationChanges(selected, BUNDLE_HID, executor, { package: whole });

            expect(changes.slice(-1)).toEqual([{ hid: TRACKING_FORM_HID, kind: 'update', dock: true, feature: BILLING }]);
        });
    });
});
