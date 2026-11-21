import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams, MigrationAction } from 'herp-types';
import ConfigMigrationAdapter from '../migrations/ConfigMigrationAdapter.js';

/**
 * @file Specs of the `delivery` param of the ensure operations. Without it an ensure replaces what
 * it is sent, as a designer save needs it. With `delivery: 'owner'` the lists of the document
 * (placements, actions, view columns, enum items, the search fields of an entity) merge additively, and a key that is written on a
 * create only (a serial's format) keeps the instance's value. With `delivery: 'dock'` only the
 * lists get the delivered entries: the document must exist and none of its own keys is written.
 * The change detection answers for the same rules.
 */

type Doc = Record<string, unknown>;

const BUNDLE_HID = 'Bundle.b00000000000000000000001';
const FORM_HID = 'Form.aa0000000000000000000001';
const VIEW_HID = 'View.aa0000000000000000000001';
const ENTITY_HID = 'Entity.e00000000000000000000001';
const LAYOUT = 'Layout.d00000000000000000000001';
const FIELD_A = 'Field__string.a00000000000000000000001';
const FIELD_HIS = 'Field__string.b00000000000000000000001';
const FIELD_DOCK = 'Field__document.c00000000000000000000001';
const STATUS_HID = 'Field__enumeration.a00000000000000000000009';
const NUMBER_HID = 'Field__serial.a00000000000000000000008';
const MENU_A = 'Menu.e00000000000000000000001';
const MENU_HIS = 'Menu.f00000000000000000000001';

const slot = (slotId: string, field: string): Doc => ({ slotId, element: { field: { fieldReference: field } } });

describe('config delivery', () => {
    let root: string;
    let adapter: ConfigMigrationAdapter;

    const write = (folder: string, file: string, data: Doc): void => {
        const directory = Path.join(root, 'shop', folder);
        Fs.mkdirSync(directory, { recursive: true });
        Fs.writeFileSync(Path.join(directory, file), yaml.dump(data));
    };

    const read = (folder: string, file: string): Doc =>
        yaml.load(Fs.readFileSync(Path.join(root, 'shop', folder, file), 'utf-8')) as Doc;

    const run = (action: MigrationAction, params: Doc): Promise<void> =>
        adapter.run(action, { bundle: 'shop', bundleHid: BUNDLE_HID, ...params } as IMigrationOperationParams);

    const kind = (action: MigrationAction, params: Doc): Promise<string> =>
        adapter.changeKind(action, { bundle: 'shop', bundleHid: BUNDLE_HID, ...params } as IMigrationOperationParams);

    beforeEach(() => {
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'herp-delivery-'));
        adapter = new ConfigMigrationAdapter(root);
        write('', 'shop.bundle.yml', { _hid: BUNDLE_HID, type: 'bundle', name: 'shop', label: 'Shop' });
    });

    afterEach(() => {
        Fs.rmSync(root, { recursive: true, force: true });
    });


    describe('a form', () => {
        const storedForm = (): Doc => ({
            _hid: FORM_HID, type: 'form', bundle: BUNDLE_HID, name: 'articleForm', label: 'Article (his)',
            headerTitle: 'his title', entity: ENTITY_HID,
            layouts: [{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_HIS)] }],
            actions: [MENU_A, MENU_HIS],
        });
        const deliveredForm = (): Doc => ({
            _hid: FORM_HID, name: 'articleForm', label: 'Article', headerTitle: 'app title', entity: ENTITY_HID,
            layouts: [{ layout: LAYOUT, slots: [slot('top', FIELD_A)] }],
            actions: [MENU_A],
        });

        beforeEach(() => write('forms', 'articleForm.form.yml', storedForm()));

        it('is replaced by an ensure without a delivery, as a designer save needs it', async () => {
            await run('ensureForm', deliveredForm());
            const form = read('forms', 'articleForm.form.yml');
            expect(form.layouts).toEqual([{ layout: LAYOUT, slots: [slot('top', FIELD_A)] }]);
            expect(form.actions).toEqual([MENU_A]);
        });

        it('keeps the placements and actions of the instance when its owner delivers it', async () => {
            await run('ensureForm', { ...deliveredForm(), delivery: 'owner' });
            const form = read('forms', 'articleForm.form.yml');
            expect(form.layouts).toEqual([{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_HIS)] }]);
            expect(form.actions).toEqual([MENU_A, MENU_HIS]);
            // The plain keys are the owner's.
            expect(form.label).toBe('Article');
            expect(form.headerTitle).toBe('app title');
            expect(form.delivery).toBeUndefined();
        });

        it('gets only the docked placements from a dock, none of its own keys', async () => {
            await run('ensureForm', {
                _hid: FORM_HID, name: 'articleForm', label: 'Taken over', headerTitle: 'taken over', delivery: 'dock',
                layouts: [{ layout: LAYOUT, slots: [slot('price-data', FIELD_DOCK)] }],
            });
            const form = read('forms', 'articleForm.form.yml');
            expect(form.layouts).toEqual([{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_HIS), slot('price-data', FIELD_DOCK)] }]);
            expect(form.label).toBe('Article (his)');
            expect(form.headerTitle).toBe('his title');
            expect(form.actions).toEqual([MENU_A, MENU_HIS]);
        });

        it('is never created by a dock', async () => {
            await expect(run('ensureForm', { name: 'missingForm', delivery: 'dock', layouts: [{ layout: LAYOUT, slots: [slot('top', FIELD_DOCK)] }] }))
                .rejects.toThrow(/missingForm.*does not exist/);
            expect(Fs.existsSync(Path.join(root, 'shop', 'forms', 'missingForm.form.yml'))).toBe(false);
        });

        it('counts as unchanged for its owner while only the instance added to it', async () => {
            await run('ensureForm', { ...deliveredForm(), delivery: 'owner' });
            expect(await kind('ensureForm', { ...deliveredForm(), delivery: 'owner' })).toBe('unchanged');
            // The same params without a delivery would take the entries of the instance out.
            expect(await kind('ensureForm', deliveredForm())).toBe('update');
        });

        it('counts as an update for a dock until its placements are there', async () => {
            const dock = { name: 'articleForm', label: 'Taken over', delivery: 'dock', layouts: [{ layout: LAYOUT, slots: [slot('price-data', FIELD_DOCK)] }] };
            expect(await kind('ensureForm', dock)).toBe('update');
            await run('ensureForm', dock);
            expect(await kind('ensureForm', dock)).toBe('unchanged');
        });
    });


    describe('an entity', () => {
        const stored = (): Doc => ({
            _hid: ENTITY_HID, type: 'entity', bundle: BUNDLE_HID, name: 'article', label: 'Article (his)',
            fields: { title: FIELD_A, hisField: FIELD_HIS },
            search: { enabled: true, fields: [{ path: 'title' }, { path: 'hisField', as: 'exact' }] },
        });
        const delivered = (): Doc => ({ _hid: ENTITY_HID, name: 'article', label: 'Article', search: { enabled: true, fields: [{ path: 'title', sortable: true }] } });

        beforeEach(() => write('entities', 'article.entity.yml', stored()));

        it('loses the search fields of the instance to an ensure without a delivery', async () => {
            await run('ensureEntity', delivered());
            expect((read('entities', 'article.entity.yml').search as Doc).fields).toEqual([{ path: 'title', sortable: true }]);
        });

        it('keeps the search fields of the instance when its owner delivers it', async () => {
            await run('ensureEntity', { ...delivered(), delivery: 'owner' });
            const entity = read('entities', 'article.entity.yml');
            expect((entity.search as Doc).fields).toEqual([{ path: 'title', sortable: true }, { path: 'hisField', as: 'exact' }]);
            expect(entity.label).toBe('Article');
            expect(entity.delivery).toBeUndefined();
            expect(await kind('ensureEntity', { ...delivered(), delivery: 'owner' })).toBe('unchanged');
        });

        it('gets only the docked search fields from a dock, none of its own keys', async () => {
            const dock = { name: 'article', label: 'Taken over', delivery: 'dock', search: { enabled: false, fields: [{ path: 'price', indexed: false }] } };
            expect(await kind('ensureEntity', dock)).toBe('update');
            await run('ensureEntity', dock);
            const entity = read('entities', 'article.entity.yml');
            expect(entity.label).toBe('Article (his)');
            expect(entity.search).toEqual({ enabled: true, fields: [{ path: 'title' }, { path: 'hisField', as: 'exact' }, { path: 'price', indexed: false }] });
            expect(await kind('ensureEntity', dock)).toBe('unchanged');
        });

        it('is never created by a dock', async () => {
            await expect(run('ensureEntity', { name: 'missing', delivery: 'dock', search: { fields: [{ path: 'price' }] } }))
                .rejects.toThrow(/missing.*does not exist/);
            expect(Fs.existsSync(Path.join(root, 'shop', 'entities', 'missing.entity.yml'))).toBe(false);
        });
    });


    describe('a view', () => {
        beforeEach(() => write('views', 'articles.view.yml', {
            _hid: VIEW_HID, type: 'view', bundle: BUNDLE_HID, name: 'articles', label: 'Articles', entity: ENTITY_HID,
            viewType: { table: { columns: [{ field: FIELD_A, sortable: true }, { field: FIELD_HIS }], rowActions: [MENU_A, MENU_HIS] } },
        }));

        it('keeps the columns and row actions of the instance when its owner delivers it', async () => {
            await run('ensureView', {
                _hid: VIEW_HID, name: 'articles', label: 'Articles', entity: ENTITY_HID, delivery: 'owner',
                viewType: { table: { columns: [{ field: FIELD_A, sortable: false }], rowActions: [MENU_A] } },
            });
            expect(read('views', 'articles.view.yml').viewType).toEqual({
                table: { columns: [{ field: FIELD_A, sortable: false }, { field: FIELD_HIS }], rowActions: [MENU_A, MENU_HIS] },
            });
        });
    });


    describe('an enumeration field', () => {
        const stored = (): Doc => ({
            _hid: STATUS_HID, type: 'field', fieldType: 'enumeration', bundle: BUNDLE_HID, name: 'orderStatus', label: 'Status (his)',
            items: { created: { label: 'Created' }, production: { label: 'In production' }, done: { label: 'Done' } },
            defaultValue: 'created',
        });
        const delivered = (): Doc => ({
            _hid: STATUS_HID, name: 'orderStatus', fieldType: 'enumeration', label: 'Status',
            items: { created: { label: 'Order created' }, done: { label: 'Done' } },
        });

        beforeEach(() => write('fields', 'orderStatus.field.yml', stored()));

        it('loses the items of the instance to an ensure without a delivery', async () => {
            await run('ensureField', delivered());
            expect(Object.keys(read('fields', 'orderStatus.field.yml').items as Doc)).toEqual(['created', 'done']);
        });

        it('keeps the items of the instance when its owner delivers it', async () => {
            await run('ensureField', { ...delivered(), delivery: 'owner' });
            const field = read('fields', 'orderStatus.field.yml');
            expect(field.items).toEqual({ created: { label: 'Order created' }, production: { label: 'In production' }, done: { label: 'Done' } });
            expect(field.label).toBe('Status');
            expect(field.delivery).toBeUndefined();
        });

        it('gets only the docked items from a dock', async () => {
            await run('ensureField', { _hid: STATUS_HID, name: 'orderStatus', fieldType: 'enumeration', label: 'Taken over', delivery: 'dock', items: { checkedIn: { label: 'Checked in' } } });
            const field = read('fields', 'orderStatus.field.yml');
            expect(Object.keys(field.items as Doc)).toEqual(['created', 'production', 'done', 'checkedIn']);
            expect(field.label).toBe('Status (his)');
        });

        it('is never created by a dock', async () => {
            await expect(run('ensureField', { _hid: 'Field__enumeration.a000000000000000000000ff', name: 'other', fieldType: 'enumeration', delivery: 'dock', items: { a: 'A' } }))
                .rejects.toThrow(/does not exist/);
        });

        it('counts as unchanged for its owner while only the instance added items', async () => {
            await run('ensureField', { ...delivered(), delivery: 'owner' });
            expect(await kind('ensureField', { ...delivered(), delivery: 'owner' })).toBe('unchanged');
            expect(await kind('ensureField', delivered())).toBe('update');
        });
    });


    describe('a serial field', () => {
        const delivered = (): Doc => ({ _hid: NUMBER_HID, name: 'orderNumber', fieldType: 'serial', label: 'Order number', format: '{{index(orderNumber;5)}}' });

        it('gets the delivered format when it is created', async () => {
            await run('ensureField', { ...delivered(), delivery: 'owner' });
            expect(read('fields', 'orderNumber.field.yml').format).toBe('{{index(orderNumber;5)}}');
        });

        it('keeps the format of the instance when its owner delivers it again', async () => {
            write('fields', 'orderNumber.field.yml', { ...delivered(), type: 'field', bundle: BUNDLE_HID, format: 'HIS-{{index(orderNumber;3)}}' });
            await run('ensureField', { ...delivered(), label: 'Order no.', delivery: 'owner' });
            const field = read('fields', 'orderNumber.field.yml');
            expect(field.format).toBe('HIS-{{index(orderNumber;3)}}');
            expect(field.label).toBe('Order no.');
            expect(await kind('ensureField', { ...delivered(), label: 'Order no.', delivery: 'owner' })).toBe('unchanged');
        });

        it('takes a new format from an ensure without a delivery', async () => {
            write('fields', 'orderNumber.field.yml', { ...delivered(), type: 'field', bundle: BUNDLE_HID, format: 'HIS-{{index(orderNumber;3)}}' });
            await run('ensureField', delivered());
            expect(read('fields', 'orderNumber.field.yml').format).toBe('{{index(orderNumber;5)}}');
        });
    });
});
