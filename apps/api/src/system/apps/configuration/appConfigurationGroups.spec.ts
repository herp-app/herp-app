import { jest } from '@jest/globals';
import type { IMigrationOperation, IValues } from 'herp-types';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import { appConfigurationGroups } from './appConfigurationGroups.js';

/**
 * @file Specs of the groups an app's delivery is applied in. A group is the app's own when it is the
 * bundle of its manifest or ships its bundle config: it is delivered as its owner. Every other group
 * belongs to another party and is a dock: its entities get fields docked and nothing else, its
 * documents and fields get list entries only. The own groups come first, so what a dock places
 * exists by the time it is docked.
 */

const OWN_BUNDLE = 'Bundle.a00000000000000000000001';
const SECOND_BUNDLE = 'Bundle.a00000000000000000000002';
const FOREIGN_BUNDLE = 'Bundle.b00000000000000000000001';
const ORDER_HID = 'Entity.a00000000000000000000010';
const PRODUCT_HID = 'Entity.b00000000000000000000010';
const PRICE_HID = 'Field__document.a00000000000000000000020';
const FORM_HID = 'Form.a00000000000000000000030';
const PRODUCT_FORM_HID = 'Form.b00000000000000000000030';
const LAYOUT = 'Layout.b00000000000000000000040';

const slot = (slotId: string, field: string): Record<string, unknown> => ({ slotId, element: { field: { fieldReference: field } } });

const own = (): Array<Record<string, unknown>> => [
    { type: 'entity', _hid: ORDER_HID, bundle: OWN_BUNDLE, name: 'order', label: 'Order', fields: { price: PRICE_HID } },
    { type: 'field', _hid: PRICE_HID, bundle: OWN_BUNDLE, name: 'price', fieldType: 'document', label: 'Price' },
    { type: 'form', _hid: FORM_HID, bundle: OWN_BUNDLE, name: 'orderForm', label: 'Order', layouts: [] },
];

const docks = (): Array<Record<string, unknown>> => [
    { type: 'entity', _hid: PRODUCT_HID, bundle: FOREIGN_BUNDLE, name: 'product', fields: { price: PRICE_HID } },
    { type: 'form', _hid: PRODUCT_FORM_HID, bundle: FOREIGN_BUNDLE, name: 'productForm', layouts: [{ layout: LAYOUT, slots: [slot('price-data', PRICE_HID)] }] },
];

const actions = (operations: Array<IMigrationOperation>): Array<string> => operations.map((operation) => operation.action);

describe('appConfigurationGroups', () => {

    beforeEach(() => {
        jest.spyOn(ConfigurationService.getInstance(), 'getConfigurationsByType').mockResolvedValue([
            { _hid: OWN_BUNDLE, type: 'bundle', name: 'ordermanagement', label: 'Ordermanagement' },
            { _hid: FOREIGN_BUNDLE, type: 'bundle', name: 'masterdata', label: 'Masterdata' },
        ] as Array<IValues> as never);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });


    it('delivers the bundle of the manifest as its owner, also without the bundle config', async () => {
        const { groups, unresolved } = await appConfigurationGroups(own() as never, OWN_BUNDLE);

        expect(unresolved).toEqual([]);
        expect(groups).toHaveLength(1);
        expect(groups[0].owned).toBe(true);
        expect(actions(groups[0].operations)).toEqual(['ensureEntity', 'ensureField', 'ensureFieldInEntity', 'ensureForm']);
        const form = groups[0].operations.find((operation) => operation.action === 'ensureForm');
        const field = groups[0].operations.find((operation) => operation.action === 'ensureField');
        expect(form?.params.delivery).toBe('owner');
        expect(field?.params.delivery).toBe('owner');
    });

    it('delivers a second bundle as its owner when the app ships its bundle config', async () => {
        const second = [
            { type: 'bundle', _hid: SECOND_BUNDLE, name: 'second', label: 'Second' },
            { type: 'form', _hid: FORM_HID, bundle: SECOND_BUNDLE, name: 'otherForm', label: 'Other', layouts: [] },
        ];
        const { groups } = await appConfigurationGroups(second as never, OWN_BUNDLE);

        expect(groups[0].owned).toBe(true);
        expect(actions(groups[0].operations)).toEqual(['ensureBundle', 'ensureForm']);
    });

    it('delivers into the bundle of another party as a dock only', async () => {
        const { groups, unresolved } = await appConfigurationGroups(docks() as never, OWN_BUNDLE);

        expect(unresolved).toEqual([]);
        expect(groups[0].owned).toBe(false);
        expect(groups[0].bundleName).toBe('masterdata');
        // The entity itself is never written: only the field is docked into it.
        expect(groups[0].operations).toEqual([
            { action: 'ensureFieldInEntity', params: { entity: 'product', key: 'price', field: PRICE_HID, bundle: 'masterdata', bundleHid: FOREIGN_BUNDLE } },
            {
                action: 'ensureForm',
                params: {
                    _hid: PRODUCT_FORM_HID, name: 'productForm', bundle: 'masterdata', bundleHid: FOREIGN_BUNDLE, delivery: 'dock',
                    layouts: [{ layout: LAYOUT, slots: [slot('price-data', PRICE_HID)] }],
                },
            },
        ]);
    });

    it('puts the own groups first, whatever the delivered order', async () => {
        const { groups } = await appConfigurationGroups([...docks(), ...own()] as never, OWN_BUNDLE);

        expect(groups.map((group) => [group.bundleName, group.owned])).toEqual([['ordermanagement', true], ['masterdata', false]]);
    });
});
