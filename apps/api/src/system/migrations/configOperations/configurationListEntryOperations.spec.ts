import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams } from 'herp-types';
import ConfigMigrationAdapter from '../ConfigMigrationAdapter.js';
import { configEvents } from '../configEvents.js';
import { isConfigOnlyMigration } from '../migrationClassification.js';

/**
 * @file Specs of `removeConfigurationListEntry`, the one way an entry leaves a list a delivery only ever adds
 * to: a placement out of a form, an item out of an enumeration, a column out of a view, a menu out
 * of a list of actions, a search field out of an entity. It names the document by type, name and bundle, the list by its key and
 * the entry by what it is told apart by. It is done when the entry or the document is not there, it
 * runs once (no ensure), and it announces the document it changed.
 */

type Doc = Record<string, unknown>;

const BUNDLE_HID = 'Bundle.b00000000000000000000001';
const LAYOUT = 'Layout.d00000000000000000000001';
const FIELD_A = 'Field__string.a00000000000000000000001';
const FIELD_B = 'Field__string.a00000000000000000000002';
const MENU_A = 'Menu.e00000000000000000000001';
const STATUS_HID = 'Field__enumeration.a00000000000000000000009';

const slot = (slotId: string, field: string): Doc => ({ slotId, element: { field: { fieldReference: field } } });

describe('removeConfigurationListEntry', () => {
    let root: string;
    let adapter: ConfigMigrationAdapter;

    const write = (folder: string, file: string, data: Doc): void => {
        const directory = Path.join(root, 'shop', folder);
        Fs.mkdirSync(directory, { recursive: true });
        Fs.writeFileSync(Path.join(directory, file), yaml.dump(data));
    };

    const read = (folder: string, file: string): Doc =>
        yaml.load(Fs.readFileSync(Path.join(root, 'shop', folder, file), 'utf-8')) as Doc;

    const params = (values: Doc): IMigrationOperationParams => ({ bundle: 'shop', ...values }) as IMigrationOperationParams;

    beforeEach(() => {
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'herp-list-entry-'));
        adapter = new ConfigMigrationAdapter(root);
        write('', 'shop.bundle.yml', { _hid: BUNDLE_HID, type: 'bundle', name: 'shop', label: 'Shop' });
        write('forms', 'articleForm.form.yml', {
            _hid: 'Form.aa0000000000000000000001', type: 'form', bundle: BUNDLE_HID, name: 'articleForm', label: 'Article',
            layouts: [{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_B)] }], actions: [MENU_A],
        });
        write('fields', 'orderStatus.field.yml', {
            _hid: STATUS_HID, type: 'field', fieldType: 'enumeration', bundle: BUNDLE_HID, name: 'orderStatus', label: 'Status',
            items: { created: { label: 'Created' }, production: { label: 'In production' } },
        });
        write('views', 'articles.view.yml', {
            _hid: 'View.aa0000000000000000000001', type: 'view', bundle: BUNDLE_HID, name: 'articles', label: 'Articles',
            viewType: { table: { columns: [{ field: FIELD_A }, { field: FIELD_B }], rowActions: [MENU_A] } },
        });
    });

    afterEach(() => {
        Fs.rmSync(root, { recursive: true, force: true });
    });


    it('is an action the config adapter supports', () => {
        expect(adapter.supports('removeConfigurationListEntry')).toBe(true);
    });

    it('takes a placement out of a form', async () => {
        const remove = params({ configType: 'form', name: 'articleForm', list: 'layouts', entry: FIELD_A });
        expect(await adapter.changeKind('removeConfigurationListEntry', remove)).toBe('update');

        await adapter.removeConfigurationListEntry(remove);

        expect(read('forms', 'articleForm.form.yml').layouts).toEqual([{ layout: LAYOUT, slots: [slot('top', FIELD_B)] }]);
        expect(await adapter.changeKind('removeConfigurationListEntry', remove)).toBe('unchanged');
    });

    it('takes a menu out of the actions of a form and a column out of a view', async () => {
        await adapter.removeConfigurationListEntry(params({ configType: 'form', name: 'articleForm', list: 'actions', entry: MENU_A }));
        await adapter.removeConfigurationListEntry(params({ configType: 'view', name: 'articles', list: 'viewType', entry: FIELD_B }));

        expect(read('forms', 'articleForm.form.yml').actions).toEqual([]);
        expect(read('views', 'articles.view.yml').viewType).toEqual({ table: { columns: [{ field: FIELD_A }], rowActions: [MENU_A] } });
    });

    it('takes an item out of an enumeration field', async () => {
        await adapter.removeConfigurationListEntry(params({ configType: 'field', name: 'orderStatus', list: 'items', entry: 'production' }));

        expect(read('fields', 'orderStatus.field.yml').items).toEqual({ created: { label: 'Created' } });
    });

    it('takes a search field out of an entity', async () => {
        write('entities', 'article.entity.yml', {
            _hid: 'Entity.e00000000000000000000001', type: 'entity', bundle: BUNDLE_HID, name: 'article', label: 'Article', fields: {},
            search: { enabled: true, fields: [{ path: 'title' }, { path: 'price', indexed: false }] },
        });

        await adapter.removeConfigurationListEntry(params({ configType: 'entity', name: 'article', list: 'search', entry: 'price' }));

        expect(read('entities', 'article.entity.yml').search).toEqual({ enabled: true, fields: [{ path: 'title' }] });
    });

    it('is done when the entry or the document is not there', async () => {
        const gone = params({ configType: 'form', name: 'articleForm', list: 'layouts', entry: 'Field__string.a000000000000000000000ff' });
        const noDocument = params({ configType: 'form', name: 'missingForm', list: 'layouts', entry: FIELD_A });

        expect(await adapter.changeKind('removeConfigurationListEntry', gone)).toBe('unchanged');
        expect(await adapter.changeKind('removeConfigurationListEntry', noDocument)).toBe('unchanged');
        await expect(adapter.removeConfigurationListEntry(gone)).resolves.toBeUndefined();
        await expect(adapter.removeConfigurationListEntry(noDocument)).resolves.toBeUndefined();
        expect(read('forms', 'articleForm.form.yml').layouts).toEqual([{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_B)] }]);
    });

    it('refuses a key that is no list of the type, naming the ones it has', async () => {
        await expect(adapter.removeConfigurationListEntry(params({ configType: 'form', name: 'articleForm', list: 'headerTitle', entry: 'x' })))
            .rejects.toThrow(/form.*no list "headerTitle".*layouts, actions, actionLayout/);
        await expect(adapter.removeConfigurationListEntry(params({ configType: 'menu', name: 'm', list: 'action', entry: 'x' })))
            .rejects.toThrow(/menu.*no list/);
    });

    it('refuses a bundle that is no config name', async () => {
        await expect(adapter.removeConfigurationListEntry({ configType: 'form', name: 'articleForm', list: 'layouts', entry: FIELD_A, bundle: '../shop' } as IMigrationOperationParams))
            .rejects.toThrow(/no config name/);
    });

    it('runs once and announces the document it changed', () => {
        const operation = { action: 'removeConfigurationListEntry' as const, params: params({ configType: 'form', name: 'articleForm', list: 'layouts', entry: FIELD_A }) };

        expect(isConfigOnlyMigration({ operations: [operation] })).toBe(false);
        expect(configEvents(operation)).toEqual([{ source: ['form', 'shop', 'articleForm'], action: 'update', hid: undefined }]);
    });
});
