import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import type { IMigrationOperation, IValues } from 'herp-types';
import ConfigMigrationAdapter from './ConfigMigrationAdapter.js';
import MigrationExecutor from './MigrationExecutor.js';
import MigrationTracker from './MigrationTracker.js';
import { bundleToEnsureOperations } from './bundleToEnsureOperations.js';

/**
 * @file Spec of bundleToEnsureOperations: round-trips (the captured operations applied through MigrationExecutor
 * and a ConfigMigrationAdapter, as an installation applies them), emit order, docks that never delete
 * foreign fields, the fail-loud rule for unmapped types and the types a capture skips. And a delivery:
 * an owner's operations are marked so lists merge, a dock emits no bundle and no entity and only
 * adds entries to what another party delivers.
 */

/** A config yml as read back. */
type ConfigYaml = Record<string, unknown>;

const BUNDLE_HID = 'Bundle.b00000000000000000000001';
const PARCEL_HID = 'Entity.e00000000000000000000001';
const CARRIER_HID = 'Entity.e00000000000000000000002';
const WIDTH_HID = 'Field__number.f0000000000000000001';
const NOTE_HID = 'Field__string.f0000000000000000002';
const SOLO_HID = 'Field__string.f0000000000000000003';
const ADMIN_HID = 'Field__string.f0000000000000000009';
const FORM_HID = 'Form.aa0000000000000000000001';
const VIEW_HID = 'View.aa0000000000000000000001';
const MENU_HID = 'Menu.aa0000000000000000000001';

/** Synthetic raw config objects for a bundle, as they would be parsed from disk. */
function sourceConfigs(): Array<IValues> {
    return [
        { _hid: BUNDLE_HID, type: 'bundle', name: 'testbundle', label: 'Test Bundle' },
        // NOTE docked into BOTH entities (multi-entity)
        { _hid: PARCEL_HID, type: 'entity', bundle: BUNDLE_HID, name: 'parcel', label: 'Parcel', fields: { width: WIDTH_HID, note: NOTE_HID } },
        { _hid: CARRIER_HID, type: 'entity', bundle: BUNDLE_HID, name: 'carrier', label: 'Carrier', fields: { note: NOTE_HID } },
        { _hid: WIDTH_HID, type: 'field', bundle: BUNDLE_HID, name: 'width', fieldType: 'number', label: 'Width', defaultValue: 0, options: { min: 0 } },
        { _hid: NOTE_HID, type: 'field', bundle: BUNDLE_HID, name: 'note', fieldType: 'string', label: 'Note' },
        { _hid: SOLO_HID, type: 'field', bundle: BUNDLE_HID, name: 'solo', fieldType: 'string', label: 'Solo' },
        { _hid: FORM_HID, type: 'form', bundle: BUNDLE_HID, name: 'parcelForm', label: 'Parcel Form', entity: PARCEL_HID, layouts: [] },
        { _hid: VIEW_HID, type: 'view', bundle: BUNDLE_HID, name: 'parcelView', label: 'Parcels', viewType: { table: {} }, entity: PARCEL_HID },
        { _hid: MENU_HID, type: 'menu', bundle: BUNDLE_HID, name: 'parcelMenu', label: 'Parcels', action: { link: VIEW_HID } },
    ];
}

function findYaml(dir: string, filename: string): string | null {
    for (const entry of Fs.readdirSync(dir, { withFileTypes: true })) {
        const full = Path.join(dir, entry.name);
        if (entry.isDirectory()) {
            const found = findYaml(full, filename);
            if (found) { return found; }
        } else if (entry.name === filename) {
            return full;
        }
    }
    return null;
}

function readConfig(dir: string, filename: string): ConfigYaml {
    const path = findYaml(dir, filename);
    if (!path) { throw new Error(`config file not found: ${filename}`); }
    return yaml.load(Fs.readFileSync(path, 'utf-8')) as ConfigYaml;
}

async function writeYaml(filePath: string, data: unknown) {
    await Fs.promises.mkdir(Path.dirname(filePath), { recursive: true });
    await Fs.promises.writeFile(filePath, yaml.dump(data));
}

async function applyOps(tmpDir: string, ops: Array<IMigrationOperation>) {
    const executor = new MigrationExecutor(new MigrationTracker());
    executor.registerAdapter(new ConfigMigrationAdapter(tmpDir));
    await executor.applyOperations(ops);
}


describe('bundleToEnsureOperations — a delivery', () => {
    let tmpDir: string;

    const MD_HID = 'Bundle.c00000000000000000000001';
    const PRODUCT_HID = 'Entity.c00000000000000000000002';
    const TITLE_HID = 'Field__string.c0000000000000000003';
    const HIS_HID = 'Field__string.c0000000000000000004';
    const PRODUCT_FORM_HID = 'Form.c00000000000000000000005';
    const LAYOUT = 'Layout.c00000000000000000000006';
    const PRICE_HID = 'Field__document.f0000000000000000007';

    const slot = (slotId: string, field: string): ConfigYaml => ({ slotId, element: { field: { fieldReference: field } } });

    /** masterdata as its owner delivers it. */
    const masterdata = (): Array<IValues> => [
        { _hid: MD_HID, type: 'bundle', name: 'masterdata', label: 'Masterdata' },
        { _hid: PRODUCT_HID, type: 'entity', bundle: MD_HID, name: 'product', label: 'Product', fields: { title: TITLE_HID } },
        { _hid: TITLE_HID, type: 'field', bundle: MD_HID, name: 'title', fieldType: 'string', label: 'Title' },
        { _hid: PRODUCT_FORM_HID, type: 'form', bundle: MD_HID, name: 'productForm', label: 'Product', entity: PRODUCT_HID, layouts: [{ layout: LAYOUT, slots: [slot('top', TITLE_HID)] }] },
    ];

    /** What another app docks into masterdata; its price field lives in its own bundle. */
    const docks = (): Array<IValues> => [
        { _hid: PRODUCT_HID, type: 'entity', bundle: MD_HID, name: 'product', fields: { price: PRICE_HID } },
        { _hid: PRODUCT_FORM_HID, type: 'form', bundle: MD_HID, name: 'productForm', layouts: [{ layout: LAYOUT, slots: [slot('price-data', PRICE_HID)] }] },
    ];

    const priceField = (): Array<IValues> => [
        { _hid: BUNDLE_HID, type: 'bundle', name: 'testbundle', label: 'Test Bundle' },
        { _hid: PRICE_HID, type: 'field', bundle: BUNDLE_HID, name: 'price', fieldType: 'document', label: 'Price', fields: {} },
    ];

    beforeEach(async () => {
        tmpDir = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-delivery-capture-'));
    });

    afterEach(async () => {
        await Fs.promises.rm(tmpDir, { recursive: true, force: true });
    });


    it('emits the same operations without a delivery as before, with none of them marked', () => {
        const ops = bundleToEnsureOperations(sourceConfigs(), 'testbundle', BUNDLE_HID);
        expect(ops.every((op) => op.params.delivery === undefined)).toBe(true);
    });

    it('marks the entities, fields and documents of an owner, not its bundle and docks', () => {
        const ops = bundleToEnsureOperations(sourceConfigs(), 'testbundle', BUNDLE_HID, { delivery: 'owner' });
        const marked = ops.filter((op) => op.params.delivery === 'owner').map((op) => op.action);
        expect([...new Set(marked)].sort()).toEqual(['ensureEntity', 'ensureField', 'ensureForm', 'ensureMenu', 'ensureView']);
        expect(ops.filter((op) => ['ensureBundle', 'ensureFieldInEntity'].includes(op.action)).every((op) => op.params.delivery === undefined)).toBe(true);
    });

    it('docks the search fields of an entity dock with an entity operation that writes nothing else', () => {
        const withSearch = [{ ...docks()[0], search: { fields: [{ path: 'price', indexed: false }] } }];
        const ops = bundleToEnsureOperations(withSearch, 'masterdata', MD_HID, { delivery: 'dock' });
        expect(ops).toEqual([
            { action: 'ensureEntity', params: { _hid: PRODUCT_HID, name: 'product', bundle: 'masterdata', bundleHid: MD_HID, delivery: 'dock', search: { fields: [{ path: 'price', indexed: false }] } } },
            { action: 'ensureFieldInEntity', params: { entity: 'product', key: 'price', field: PRICE_HID, bundle: 'masterdata', bundleHid: MD_HID } },
        ]);
    });

    it('emits only docks for a dock: no bundle, no entity, every other operation marked', () => {
        const ops = bundleToEnsureOperations(docks(), 'masterdata', MD_HID, { delivery: 'dock' });
        expect(ops.map((op) => [op.action, op.params.delivery])).toEqual([['ensureFieldInEntity', undefined], ['ensureForm', 'dock']]);
    });

    it('docks into the entity and form of another party and keeps them the owner\'s', async () => {
        await applyOps(tmpDir, bundleToEnsureOperations(masterdata(), 'masterdata', MD_HID, { delivery: 'owner' }));
        await applyOps(tmpDir, bundleToEnsureOperations(priceField(), 'testbundle', BUNDLE_HID, { delivery: 'owner' }));
        await applyOps(tmpDir, bundleToEnsureOperations(docks(), 'masterdata', MD_HID, { delivery: 'dock' }));

        const product = readConfig(tmpDir, 'product.entity.yml');
        expect(product.fields).toEqual({ title: TITLE_HID, price: PRICE_HID });
        expect(product.label).toBe('Product');
        const form = readConfig(tmpDir, 'productForm.form.yml');
        expect(form.label).toBe('Product');
        expect(form.layouts).toEqual([{ layout: LAYOUT, slots: [slot('top', TITLE_HID), slot('price-data', PRICE_HID)] }]);
    });

    it('keeps what was docked and what the instance added when the owner delivers again', async () => {
        await applyOps(tmpDir, bundleToEnsureOperations(masterdata(), 'masterdata', MD_HID, { delivery: 'owner' }));
        await applyOps(tmpDir, bundleToEnsureOperations(priceField(), 'testbundle', BUNDLE_HID, { delivery: 'owner' }));
        await applyOps(tmpDir, bundleToEnsureOperations(docks(), 'masterdata', MD_HID, { delivery: 'dock' }));

        // The instance places a field of its own into the delivered form.
        const formPath = findYaml(tmpDir, 'productForm.form.yml') as string;
        const stored = readConfig(tmpDir, 'productForm.form.yml');
        (stored.layouts as Array<{ slots: Array<ConfigYaml> }>)[0].slots.push(slot('top', HIS_HID));
        await writeYaml(formPath, stored);

        await applyOps(tmpDir, bundleToEnsureOperations(masterdata(), 'masterdata', MD_HID, { delivery: 'owner' }));

        expect(readConfig(tmpDir, 'product.entity.yml').fields).toEqual({ title: TITLE_HID, price: PRICE_HID });
        expect(readConfig(tmpDir, 'productForm.form.yml').layouts).toEqual([{
            layout: LAYOUT, slots: [slot('top', TITLE_HID), slot('price-data', PRICE_HID), slot('top', HIS_HID)],
        }]);
    });

    it('fails a dock into an entity that is not there, and creates nothing', async () => {
        await applyOps(tmpDir, bundleToEnsureOperations(priceField(), 'testbundle', BUNDLE_HID, { delivery: 'owner' }));
        await writeYaml(Path.join(tmpDir, 'masterdata', 'masterdata.bundle.yml'), { _hid: MD_HID, type: 'bundle', name: 'masterdata', label: 'Masterdata' });

        await expect(applyOps(tmpDir, bundleToEnsureOperations(docks(), 'masterdata', MD_HID, { delivery: 'dock' }))).rejects.toThrow(/product/);
        expect(findYaml(tmpDir, 'product.entity.yml')).toBeNull();
        expect(findYaml(tmpDir, 'productForm.form.yml')).toBeNull();
    });
});


describe('bundleToEnsureOperations', () => {
    let tmpDir: string;

    beforeEach(async () => {
        tmpDir = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-capture-'));
    });

    afterEach(async () => {
        await Fs.promises.rm(tmpDir, { recursive: true, force: true });
    });


    it('round-trips a bundle: applying captured ops reproduces entities, fields, docks and docs', async () => {
        const ops = bundleToEnsureOperations(sourceConfigs(), 'testbundle', BUNDLE_HID);
        await applyOps(tmpDir, ops);

        // entity + its fields map, rebuilt via ensureFieldInEntity (order-independent contents)
        const parcel = readConfig(tmpDir, 'parcel.entity.yml');
        expect(parcel._hid).toBe(PARCEL_HID);
        expect(parcel.fields).toEqual({ width: WIDTH_HID, note: NOTE_HID });

        // MULTI-ENTITY: the same field docked into the second entity too
        const carrier = readConfig(tmpDir, 'carrier.entity.yml');
        expect(carrier.fields).toEqual({ note: NOTE_HID });

        // field file: stable hid + value keys + passthrough survive
        const width = readConfig(tmpDir, 'width.field.yml');
        expect(width._hid).toBe(WIDTH_HID);
        expect(width.fieldType).toBe('number');
        expect(width.defaultValue).toBe(0);
        expect(width.options).toEqual({ min: 0 });

        // standalone field exists
        expect(findYaml(tmpDir, 'solo.field.yml')).not.toBeNull();

        // document types reproduced with stable hids + refs
        expect(readConfig(tmpDir, 'parcelForm.form.yml')._hid).toBe(FORM_HID);
        expect(readConfig(tmpDir, 'parcelView.view.yml').entity).toBe(PARCEL_HID);
        expect(readConfig(tmpDir, 'parcelMenu.menu.yml').action).toEqual({ link: VIEW_HID });
    });


    it('captures a layoutEmbedded: emits ensureLayoutEmbedded and round-trips its embeddedType into layouts/', async () => {
        const EMBEDDED_HID = 'LayoutEmbedded.aa0000000000000000000009';
        const APP_HID = 'App.a00000000000000000000001';
        const configs: Array<IValues> = [
            ...sourceConfigs(),
            {
                _hid: EMBEDDED_HID, type: 'layoutEmbedded', bundle: BUNDLE_HID,
                name: 'parcelActions', label: 'Parcel Actions', description: 'Trigger actions',
                embeddedType: { app: { app: APP_HID, endpoint: 'ui/actions' } },
            },
        ];

        const ops = bundleToEnsureOperations(configs, 'testbundle', BUNDLE_HID);
        expect(ops.some((o) => o.action === 'ensureLayoutEmbedded')).toBe(true);

        await applyOps(tmpDir, ops);

        const file = findYaml(tmpDir, 'parcelActions.layoutEmbedded.yml');
        expect(file).not.toBeNull();
        expect(file).toMatch(/[/\\]layouts[/\\]/); // his-consistent folder, next to layouts

        const embedded = readConfig(tmpDir, 'parcelActions.layoutEmbedded.yml');
        expect(embedded._hid).toBe(EMBEDDED_HID);
        expect(embedded.type).toBe('layoutEmbedded');
        expect(embedded.description).toBe('Trigger actions');
        expect(embedded.embeddedType).toEqual({ app: { app: APP_HID, endpoint: 'ui/actions' } });
    });


    it('captures a fieldWidgetType before the fieldWidgets that point at it and round-trips its source', async () => {
        const TYPE_HID = 'FieldWidgetType.aa0000000000000000000010';
        const WIDGET_HID = 'FieldWidget.aa0000000000000000000011';
        const APP_HID = 'App.a00000000000000000000001';
        const configs: Array<IValues> = [
            ...sourceConfigs(),
            {
                _hid: TYPE_HID, type: 'fieldWidgetType', bundle: BUNDLE_HID,
                name: 'priceInput', label: 'Price', widgetType: 'input', forFieldsOf: 'Field__string',
                source: { app: APP_HID, entry: 'widgets/price.js', export: 'priceInput' },
            },
            {
                _hid: WIDGET_HID, type: 'fieldWidget', bundle: BUNDLE_HID,
                name: 'notePrice', label: 'Note Price', widgetType: TYPE_HID, forField: NOTE_HID, configuration: {},
            },
        ];

        const actions = bundleToEnsureOperations(configs, 'testbundle', BUNDLE_HID).map((o) => o.action);
        expect(actions.indexOf('ensureFieldWidgetType')).toBeGreaterThan(-1);
        expect(actions.indexOf('ensureFieldWidgetType')).toBeLessThan(actions.indexOf('ensureFieldWidget'));

        await applyOps(tmpDir, bundleToEnsureOperations(configs, 'testbundle', BUNDLE_HID));

        const file = findYaml(tmpDir, 'priceInput.fieldWidgetType.yml');
        expect(file).toMatch(/[/\\]fieldWidgetTypes[/\\]/);
        const written = readConfig(tmpDir, 'priceInput.fieldWidgetType.yml');
        expect(written._hid).toBe(TYPE_HID);
        expect(written.widgetType).toBe('input');
        expect(written.source).toEqual({ app: APP_HID, entry: 'widgets/price.js', export: 'priceInput' });
        expect(readConfig(tmpDir, 'notePrice.fieldWidget.yml').widgetType).toBe(TYPE_HID);
    });


    it('fails loud on a config type with no emit mapping instead of dropping it silently', () => {
        const configs: Array<IValues> = [
            ...sourceConfigs(),
            { _hid: 'Unmapped.a00000000000000000000001', type: 'unmappedType', bundle: BUNDLE_HID, name: 'x', label: 'X' },
        ];
        expect(() => bundleToEnsureOperations(configs, 'testbundle', BUNDLE_HID)).toThrow(/no emit mapping/);
    });


    // An app owning the bundle files its registration and two documents beside it under the same
    // bundle hid: where this installation runs it, and the admin's settings values. A capture
    // ships none of them — and must not fail over them either.
    it('skips the app record and the documents filed beside it', () => {
        const configs: Array<Record<string, unknown>> = [
            ...sourceConfigs(),
            { _hid: 'App.a00000000000000000000001', type: 'app', bundle: BUNDLE_HID, name: 'shipping', label: 'Shipping' },
            { type: 'appInstance', bundle: BUNDLE_HID, name: 'shipping', host: 'localhost' },
            { type: 'appSettings', bundle: BUNDLE_HID, name: 'shipping', app: 'App.a00000000000000000000001', values: { url: 'x' } },
        ];
        const operations = bundleToEnsureOperations(configs, 'testbundle', BUNDLE_HID);
        expect(operations).toEqual(bundleToEnsureOperations(sourceConfigs(), 'testbundle', BUNDLE_HID));
    });


    it('emits ops in dependency order: bundle < entities < fields < docks < doc types', async () => {
        const actions: Array<string> = bundleToEnsureOperations(sourceConfigs(), 'testbundle', BUNDLE_HID).map((o) => o.action);
        const first = (a: string) => actions.indexOf(a);
        expect(first('ensureBundle')).toBeLessThan(first('ensureEntity'));
        expect(first('ensureEntity')).toBeLessThan(first('ensureField'));
        expect(first('ensureField')).toBeLessThan(first('ensureFieldInEntity'));
        expect(first('ensureFieldInEntity')).toBeLessThan(first('ensureView'));
        expect(actions.filter((a) => a === 'ensureFieldInEntity')).toHaveLength(3); // width→parcel, note→parcel, note→carrier
    });


    it('never deletes foreign fields: docking preserves an admin-added field the app does not know about', async () => {
        // Pre-seed the target as if an admin already built the parcel entity with their own field.
        await writeYaml(Path.join(tmpDir, 'testbundle', 'testbundle.bundle.yml'), {
            _hid: BUNDLE_HID, type: 'bundle', name: 'testbundle', label: 'Test Bundle',
        });
        await writeYaml(Path.join(tmpDir, 'testbundle', 'entities', 'parcel.entity.yml'), {
            _hid: PARCEL_HID, type: 'entity', bundle: BUNDLE_HID, name: 'parcel', label: 'Parcel',
            fields: { adminNote: ADMIN_HID },
        });
        await writeYaml(Path.join(tmpDir, 'testbundle', 'fields', 'adminNote.field.yml'), {
            _hid: ADMIN_HID, type: 'field', bundle: BUNDLE_HID, name: 'adminNote', fieldType: 'string', label: 'Admin Note',
        });

        await applyOps(tmpDir, bundleToEnsureOperations(sourceConfigs(), 'testbundle', BUNDLE_HID));

        // Admin field survives AND the app's fields were added alongside it.
        const parcel = readConfig(tmpDir, 'parcel.entity.yml');
        expect(parcel.fields).toEqual({ adminNote: ADMIN_HID, width: WIDTH_HID, note: NOTE_HID });
    });
});
