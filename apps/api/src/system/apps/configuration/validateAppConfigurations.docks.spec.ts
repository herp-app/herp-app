import type { IAppInstallationData, IValues } from 'herp-types';
import TestSetup from '../../../../test/TestSetup.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';

/**
 * @file Specs for validateAppConfigurations with docks: what an app delivers into a bundle that is
 * not its own. A dock adds fields to an entity and list entries to a form, a view or an enumeration
 * that this instance already has. It is refused before the first write when its target is missing
 * (the owner is not installed), is another object than the dock names, has no list to add to, when
 * a key is taken by somebody else, when it places something the app does not deliver, or when it
 * carries keys of the document itself. An object of the app's own bundle is held to none of this.
 * Dock or own: two placements of one layout never share a stable id.
 * An entity the system provides (tenants, users) is a target too, although this instance has no
 * file of it: the dock is checked against the system's entity, by the same rules.
 */

type Delivered = NonNullable<IAppInstallationData['configurations']>[number];

const OWN_BUNDLE = 'Bundle.a00000000000000000000001';
const MD_BUNDLE = 'Bundle.b00000000000000000000001';
const PRODUCT_HID = 'Entity.b00000000000000000000010';
const TITLE_HID = 'Field__string.b00000000000000000000020';
const STATUS_HID = 'Field__enumeration.b00000000000000000000021';
const FORM_HID = 'Form.b00000000000000000000030';
const VIEW_HID = 'View.b00000000000000000000031';
const MENU_HID = 'Menu.b00000000000000000000032';
const LAYOUT_HID = 'Layout.b00000000000000000000040';
const PRICE_HID = 'Field__string.a00000000000000000000020';
const OTHER_HID = 'Field__string.c00000000000000000000020';

/** The system's bundle and its entity of the tenants, as the core seeds them in code. */
const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const TENANTS_HID = 'Entity.69f0e00100000000000000b1';

const slot = (slotId: string, field: string): Record<string, unknown> => ({ slotId, element: { field: { fieldReference: field } } });

/** What this instance has: masterdata, delivered by another app. */
const installed = (): Array<IValues> => [
    { _hid: OWN_BUNDLE, type: 'bundle', name: 'ordermanagement', label: 'Ordermanagement' },
    { _hid: MD_BUNDLE, type: 'bundle', name: 'masterdata', label: 'Masterdata' },
    { _hid: PRODUCT_HID, type: 'entity', bundle: MD_BUNDLE, name: 'product', label: 'Product', fields: { title: TITLE_HID } },
    { _hid: TITLE_HID, type: 'field', bundle: MD_BUNDLE, fieldType: 'string', name: 'title', label: 'Title' },
    { _hid: STATUS_HID, type: 'field', bundle: MD_BUNDLE, fieldType: 'enumeration', name: 'lifecycle', label: 'Lifecycle', items: { active: { label: 'Active' } } },
    { _hid: FORM_HID, type: 'form', bundle: MD_BUNDLE, name: 'productForm', label: 'Product', entity: PRODUCT_HID, layouts: [{ layout: LAYOUT_HID, slots: [slot('top', TITLE_HID)] }] },
    { _hid: VIEW_HID, type: 'view', bundle: MD_BUNDLE, name: 'products', label: 'Products', entity: PRODUCT_HID, viewType: { cardList: { display: 'Display.b00000000000000000000050' } } },
    { _hid: MENU_HID, type: 'menu', bundle: MD_BUNDLE, name: 'products', label: 'Products' },
    { _hid: LAYOUT_HID, type: 'layout', bundle: MD_BUNDLE, name: 'productLayout', label: 'Product layout' },
    { _hid: OTHER_HID, type: 'field', bundle: MD_BUNDLE, fieldType: 'string', name: 'other', label: 'Other' },
] as Array<IValues>;

/** The field the app delivers in its own bundle and docks into masterdata. */
const priceField: Delivered = { _hid: PRICE_HID, type: 'field', bundle: OWN_BUNDLE, fieldType: 'string', name: 'price', label: 'Price' };

const entityDock = (fields: Record<string, string> = { price: PRICE_HID }, extra: Record<string, unknown> = {}): Delivered =>
    ({ _hid: PRODUCT_HID, type: 'entity', bundle: MD_BUNDLE, name: 'product', fields, ...extra });

const formDock = (slots: Array<Record<string, unknown>> = [slot('price-data', PRICE_HID)], extra: Record<string, unknown> = {}): Delivered =>
    ({ _hid: FORM_HID, type: 'form', bundle: MD_BUNDLE, name: 'productForm', layouts: [{ layout: LAYOUT_HID, slots }], ...extra });

/** Every problem a validation names, in order; none when it passes. */
async function problemsOf(configurations: Array<Delivered>): Promise<Array<string>> {
    try {
        await validateAppConfigurations(configurations, OWN_BUNDLE);
        return [];
    } catch (e) {
        return (e instanceof Error ? e.message : String(e)).split('\n- ').slice(1);
    }
}


describe('validateAppConfigurations — docks into the bundle of another party', () => {
    const test = new TestSetup();
    let onInstance: Array<IValues>;

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        onInstance = installed();
        test.spy(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => onInstance);
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it('accepts a field docked into an entity and placed into a form of another party', async () => {
        expect(await problemsOf([priceField, entityDock(), formDock()])).toEqual([]);
    });

    it('accepts the same docks again once they are applied', async () => {
        (onInstance[2].fields as Record<string, string>).price = PRICE_HID;
        (onInstance[5].layouts as Array<{ slots: Array<unknown> }>)[0].slots.push(slot('price-data', PRICE_HID));
        expect(await problemsOf([priceField, entityDock(), formDock()])).toEqual([]);
    });

    it('names the owner that is not installed when the target of a dock is missing', async () => {
        onInstance = onInstance.filter((configuration) => configuration._hid !== PRODUCT_HID && configuration._hid !== FORM_HID);
        const problems = await problemsOf([priceField, entityDock(), formDock()]);
        expect(problems).toHaveLength(2);
        expect(problems[0]).toMatch(/entity "product".*does not have.*install the app that delivers it first/);
        expect(problems[1]).toMatch(/form "productForm".*does not have/);
    });

    it('refuses a dock that names its target by another name', async () => {
        const problems = await problemsOf([priceField, entityDock({ price: PRICE_HID }, { name: 'article' })]);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/entity "article".*is entity "product"/);
    });

    it('refuses a new object in a bundle that is not the app\'s own', async () => {
        const menu: Delivered = { _hid: 'Menu.a00000000000000000000099', type: 'menu', bundle: MD_BUNDLE, name: 'prices', label: 'Prices' };
        const problems = await problemsOf([menu]);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/menu "prices".*not the app's own.*menu has no list/);
    });

    it('refuses a dock under a key somebody else holds', async () => {
        const problems = await problemsOf([priceField, entityDock({ title: PRICE_HID })]);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/key "title".*already holds/);
    });

    it('refuses to dock or place what the app does not deliver itself', async () => {
        const problems = await problemsOf([priceField, entityDock({ other: OTHER_HID }), formDock([slot('top', OTHER_HID)])]);
        expect(problems).toHaveLength(2);
        expect(problems[0]).toMatch(/entity "product".*does not deliver/);
        expect(problems[1]).toMatch(/form "productForm".*does not deliver/);
    });

    it('refuses a dock that carries keys of the document itself', async () => {
        const problems = await problemsOf([priceField, entityDock({ price: PRICE_HID }, { label: 'Article' }), formDock(undefined, { headerTitle: 'x' })]);
        expect(problems).toHaveLength(2);
        expect(problems[0]).toMatch(/entity "product".*label/);
        expect(problems[1]).toMatch(/form "productForm".*headerTitle/);
    });

    it('accepts a search field for a field the dock adds, and refuses one for a field it does not add', async () => {
        expect(await problemsOf([priceField, entityDock({ price: PRICE_HID }, { search: { fields: [{ path: 'price', indexed: false }] } })])).toEqual([]);

        const problems = await problemsOf([priceField, entityDock({ price: PRICE_HID }, { search: { fields: [{ path: 'title' }] } })]);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/entity "product".*search field "title".*does not dock/);
    });

    it('refuses a column docked into a view that is no table', async () => {
        const viewDock: Delivered = { _hid: VIEW_HID, type: 'view', bundle: MD_BUNDLE, name: 'products', viewType: { table: { columns: [{ field: PRICE_HID }] } } };
        const problems = await problemsOf([priceField, viewDock]);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/view "products".*cardList/);
    });

    it('accepts a new item docked into an enumeration and refuses to change one that is there', async () => {
        const itemDock = (items: Record<string, unknown>): Delivered =>
            ({ _hid: STATUS_HID, type: 'field', bundle: MD_BUNDLE, fieldType: 'enumeration', name: 'lifecycle', items });

        expect(await problemsOf([itemDock({ archived: { label: 'Archived' } })])).toEqual([]);
        const problems = await problemsOf([itemDock({ active: { label: 'Taken over' } })]);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/item "active".*already/);
    });

    describe('into an entity the system provides', () => {
        const tenantDock = (fields: Record<string, string> = { price: PRICE_HID }, extra: Record<string, unknown> = {}): Delivered =>
            ({ _hid: TENANTS_HID, type: 'entity', bundle: SYSTEM_BUNDLE, name: 'tenants', fields, ...extra });

        it('accepts a field docked into it, although this instance has no file of the entity', async () => {
            expect(onInstance.some((configuration) => configuration._hid === TENANTS_HID)).toBe(false);
            expect(await problemsOf([priceField, tenantDock()])).toEqual([]);
        });

        it('accepts the dock again once it is applied and the instance has the file with the docked field', async () => {
            onInstance.push({ _hid: TENANTS_HID, type: 'entity', bundle: SYSTEM_BUNDLE, name: 'tenants', label: 'Tenant', fields: { price: PRICE_HID } } as IValues);
            expect(await problemsOf([priceField, tenantDock()])).toEqual([]);
        });

        it('refuses a dock under a key the system gave the entity, also when the file of the instance does not list it', async () => {
            const problems = await problemsOf([priceField, tenantDock({ timezone: PRICE_HID })]);
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(/entity "tenants".*key "timezone" already holds/);

            // The file of an instance holds only what was docked: the system's own fields count all the same.
            onInstance.push({ _hid: TENANTS_HID, type: 'entity', bundle: SYSTEM_BUNDLE, name: 'tenants', label: 'Tenant', fields: {} } as IValues);
            expect(await problemsOf([priceField, tenantDock({ timezone: PRICE_HID })])).toHaveLength(1);
        });

        it('refuses a dock that names the entity by another name, or carries keys of the entity itself', async () => {
            expect((await problemsOf([priceField, tenantDock({ price: PRICE_HID }, { name: 'mandants' })]))[0]).toMatch(/entity "mandants".*is entity "tenants"/);
            expect((await problemsOf([priceField, tenantDock({ price: PRICE_HID }, { label: 'Mandant' })]))[0]).toMatch(/a dock carries only what it adds/);
        });

        it('refuses a new entity in the system bundle, which nobody but the core adds to', async () => {
            const problems = await problemsOf([priceField, { _hid: 'Entity.a00000000000000000000099', type: 'entity', bundle: SYSTEM_BUNDLE, name: 'ledger', fields: { price: PRICE_HID } }]);
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(/entity "ledger".*does not have/);
        });
    });

    it('refuses two placements of one stable id in a layout, in a dock and in an own form alike', async () => {
        const id = 'Item.aaaaaaaaaaaaaaaaaaaaaaaa';
        const secondField: Delivered = { _hid: 'Field__string.a00000000000000000000021', type: 'field', bundle: OWN_BUNDLE, fieldType: 'string', name: 'note', label: 'Note' };
        const twice = [{ ...slot('price-data', PRICE_HID), _hid: id }, { ...slot('price-data', String(secondField._hid)), _hid: id }];
        const ownForm: Delivered = { _hid: 'Form.a00000000000000000000031', type: 'form', bundle: OWN_BUNDLE, name: 'priceForm', label: 'Price', entity: PRODUCT_HID, layouts: [{ layout: LAYOUT_HID, slots: twice }] };

        const problems = await problemsOf([priceField, secondField, formDock(twice), ownForm]);
        expect(problems).toHaveLength(2);
        expect(problems[0]).toMatch(/form "productForm".*Item\.aaaaaaaaaaaaaaaaaaaaaaaa.*twice/);
        expect(problems[1]).toMatch(/form "priceForm".*Item\.aaaaaaaaaaaaaaaaaaaaaaaa.*twice/);
    });

    it('holds an object of the app\'s own bundle to none of this, also without the bundle config', async () => {
        const entity: Delivered = { _hid: 'Entity.a00000000000000000000099', type: 'entity', bundle: OWN_BUNDLE, name: 'priceList', label: 'Price list', fields: { price: PRICE_HID } };
        expect(await problemsOf([priceField, entity])).toEqual([]);
    });
});
