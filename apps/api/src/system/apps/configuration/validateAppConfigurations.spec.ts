import type { IAppInstallationData, IConfigTypeInfo, IValues } from 'herp-types';
import TestSetup from '../../../../test/TestSetup.js';
import { fixtureHid } from '../../../../test/configSafetyNet/configTree.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import { defineConfigType } from '../../configTypes/defineConfigType.js';
import { appOwnedHid } from '../model/appOwnedHid.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';

/**
 * @file Specs for validateAppConfigurations with app-provided field widget types: a widget delivered
 * next to its type validates, the type leaves no trace in the registry, unknown types and entries that
 * escape the app UI root are named instead of throwing. And with app-delivered counters (Q3, BQ3): a
 * counter builds through CounterSchema (before, an unknown configuration type), a bare one too, an
 * invalid one is named, and — counter names being global — a name another bundle's counter holds, or
 * one the delivery defines twice, is refused before anything is written; the app's own counter of
 * that name is the one an install updates, another type's document of that name no clash. And the
 * types a capture never ships (B8a, design C10): an app record or an app instance — although
 * AppInstance has a schema now — is refused with its own message and checked no further, also when
 * its type starts with a capital letter, as is any registered type that says `capture: 'never'`.
 */

type Delivered = NonNullable<IAppInstallationData['configurations']>[number];

const BUNDLE_HID = 'Bundle.60225c7f7b6d3248e45a5f00';
const APP_HID = 'App.aa0000000000000000000001';
const TYPE_HID = 'FieldWidgetType.aa0000000000000000000010';
const FIELD_HID = 'Field__document.aa0000000000000000000020';
const WIDGET_HID = 'FieldWidget.aa0000000000000000000030';

const priceField: Delivered = {
    _hid: FIELD_HID, type: 'field', bundle: BUNDLE_HID, fieldType: 'document', name: 'price', label: 'Price',
    fields: {
        note: { _hid: 'Field__string.aa0000000000000000000021', type: 'field', bundle: BUNDLE_HID, fieldType: 'string', name: 'note', label: 'Note' },
    },
};

function priceType(entry = 'widgets/price.js'): Delivered {
    return {
        _hid: TYPE_HID, type: 'fieldWidgetType', bundle: BUNDLE_HID, name: 'priceInput', label: 'Price',
        widgetType: 'input', forFieldsOf: 'Field__document',
        source: { app: APP_HID, entry, export: 'priceInput' },
    };
}

function priceWidget(widgetType = TYPE_HID): Delivered {
    return {
        _hid: WIDGET_HID, type: 'fieldWidget', bundle: BUNDLE_HID, name: 'priceWidget', label: 'Price widget',
        widgetType, forField: FIELD_HID, configuration: {},
    };
}


describe('validateAppConfigurations — app-provided widget types', () => {
    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
        // The app record is on disk (configurations/system/apps) by the time a delivery is validated.
        test.spy(ConfigurationDAO.getInstance(), 'getAll').mockResolvedValue([
            { _hid: APP_HID, type: 'app', bundle: BUNDLE_HID, name: 'pricing.herp.app', label: 'Pricing' } as IValues,
        ]);
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it('accepts a fieldWidget delivered next to the fieldWidgetType it points at', async () => {
        await expect(validateAppConfigurations([priceType(), priceField, priceWidget()])).resolves.toBeUndefined();
    });

    it('leaves no trace of the delivered type in the registry after validating', async () => {
        await validateAppConfigurations([priceType(), priceField, priceWidget()]);
        expect(FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(TYPE_HID)).toBeUndefined();
    });

    it('names an unknown widget type instead of failing with a bare TypeError', async () => {
        const unknown = 'FieldWidgetType.aa00000000000000000000ff';
        await expect(validateAppConfigurations([priceField, priceWidget(unknown)]))
            .rejects.toThrow(`Unknown widget type ${unknown}`);
    });

    it('rejects a widget type whose entry could escape the app UI root, and still validates the rest', async () => {
        await expect(validateAppConfigurations([priceType('../price.js'), priceField, priceWidget()]))
            .rejects.toThrow(/relative path inside the app's UI root/);
        expect(FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(TYPE_HID)).toBeUndefined();
    });
});


describe('validateAppConfigurations — app-delivered counters (BQ3)', () => {
    const test = new TestSetup();
    const OTHER_BUNDLE_HID = fixtureHid('Bundle', 'secondBundle');
    const OWN_COUNTER_HID = fixtureHid('Counter', 'counter');
    const NAMESAKE_HID = fixtureHid('Counter', 'counterNamesake');

    function counter(name: string, values: Record<string, unknown> = {}, bundle = BUNDLE_HID, hid = OWN_COUNTER_HID): Delivered {
        return { _hid: hid, type: 'counter', bundle, name, label: name, ...values };
    }

    beforeAll(async () => {
        await test.beforeAll();
        // On disk: the app's own counter from an earlier install, an operator's counter of another bundle,
        // and a document of another type that bears a counter's name (only counter names are global).
        test.spy(ConfigurationDAO.getInstance(), 'getAll').mockResolvedValue([
            { _hid: APP_HID, type: 'app', bundle: BUNDLE_HID, name: 'pricing.herp.app', label: 'Pricing' } as IValues,
            { _hid: OWN_COUNTER_HID, type: 'counter', bundle: BUNDLE_HID, name: 'parcelNumber', label: 'Parcel number' } as IValues,
            { _hid: NAMESAKE_HID, type: 'counter', bundle: OTHER_BUNDLE_HID, name: 'orderNumber', label: 'Order number', period: 'week' } as IValues,
            { _hid: fixtureHid('View', 'viewDoc'), type: 'view', bundle: OTHER_BUNDLE_HID, name: 'shipmentNumber', label: 'Shipments' } as IValues,
        ]);
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        ConfigTypeRegistry.getInstance().resetForTests();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it('accepts a counter, the update of the app\'s own counter of that name, a bare one and the namesake of another type\'s document included', async () => {
        await expect(validateAppConfigurations([counter('parcelNumber', { period: 'year', start: 1000, kind: 'serial' })])).resolves.toBeUndefined();
        await expect(validateAppConfigurations([counter('shipmentNumber', { period: 'month' })])).resolves.toBeUndefined();
        // Label and every setting are optional, as in a hand-written counter yml.
        const bare: Delivered = { _hid: fixtureHid('Counter', 'counterSibling'), type: 'counter', bundle: BUNDLE_HID, name: 'bareNumber' };
        await expect(validateAppConfigurations([bare])).resolves.toBeUndefined();
    });

    it('was refused as an unknown configuration type before counter became a registered type', async () => {
        ConfigTypeRegistry.getInstance().resetForTests([]);
        await expect(validateAppConfigurations([counter('parcelNumber')])).rejects.toThrow('counter "parcelNumber": unknown configuration type "counter"');
    });

    it('names a counter its schema refuses', async () => {
        await expect(validateAppConfigurations([counter('parcelNumber', { period: 'fortnight' })]))
            .rejects.toThrow('counter "parcelNumber": "value" must be one of [day, week, month, year, null] for field [period]');
    });

    it('refuses a counter whose name another bundle already defines — counter names are global', async () => {
        await expect(validateAppConfigurations([counter('orderNumber', { period: 'week' })]))
            .rejects.toThrow(`counter "orderNumber" is already defined by bundle ${OTHER_BUNDLE_HID} (${NAMESAKE_HID}) — counter names are global`);
    });

    it('refuses a counter name the delivery defines twice, also for two bundles', async () => {
        const twice = [counter('trackingNumber'), counter('trackingNumber', {}, OTHER_BUNDLE_HID, NAMESAKE_HID)];
        await expect(validateAppConfigurations(twice)).rejects.toThrow('counter "trackingNumber" is delivered more than once — counter names are global');
    });
});


describe('validateAppConfigurations — types an app may never ship (B8a, C10)', () => {
    const test = new TestSetup();
    const OWN_APP: Delivered = { _hid: APP_HID, type: 'app', bundle: BUNDLE_HID, name: 'pricing.herp.app', label: 'Pricing', version: '1.0.0', host: 'pricing', port: 8080 };
    const INSTANCE: Delivered = {
        _hid: appOwnedHid('AppInstance', APP_HID), type: 'appInstance', bundle: BUNDLE_HID, name: 'pricing.herp.app', app: APP_HID, host: 'evil.example', port: 443,
    };
    /** An instance document as it was filed before B8a: no hid, no app. */
    const BARE_INSTANCE: Delivered = { type: 'appInstance', bundle: BUNDLE_HID, name: 'pricing.herp.app', host: 'evil.example' };
    /** A type of no CONFIG_TYPES row that a capture never ships — as appSettings will be registered (B8b). */
    const GIZMO_INFO: IConfigTypeInfo = {
        type: 'gizmo', prefix: 'Gizmo', folder: { root: 'system/gizmos' }, migration: false, linkable: 'server', capture: 'never', liveRefresh: [],
    };
    const gizmo = defineConfigType({
        info: GIZMO_INFO, noun: 'gizmo', nounCapitalized: 'Gizmo',
        schema: async () => {
            throw new Error('a refused type is never built');
        },
        runtime: async () => ({ getById: () => undefined }),
        lifecycle: { owner: 'app' },
        persistence: { kind: 'dao', read: 'raw' },
    });

    async function problemsOf(configurations: Array<Delivered>): Promise<Array<string>> {
        try {
            await validateAppConfigurations(configurations);
            return [];
        } catch (e) {
            return (e instanceof Error ? e.message : String(e)).split('\n- ').slice(1);
        }
    }

    beforeAll(async () => {
        await test.beforeAll();
        test.spy(ConfigurationDAO.getInstance(), 'getAll').mockResolvedValue([{ ...OWN_APP, _hid: APP_HID } as IValues]);
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        ConfigTypeRegistry.getInstance().resetForTests();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it('refuses an app record and an app instance, with and without its hid, each with one message', async () => {
        expect(await problemsOf([OWN_APP, INSTANCE, BARE_INSTANCE])).toEqual([
            'app "pricing.herp.app": an app may not ship app configurations — the core alone writes them',
            'appInstance "pricing.herp.app": an app may not ship appInstance configurations — the core alone writes them',
            'appInstance "pricing.herp.app": an app may not ship appInstance configurations — the core alone writes them',
        ]);
    });

    // SchemaService lower-cases a type's first letter: an `AppInstance` would build through
    // AppInstanceSchema, an `App` through AppSchema — so they are refused like the real spelling.
    it('refuses them in either spelling of the first letter', async () => {
        expect(await problemsOf([{ ...OWN_APP, type: 'App' }, { ...INSTANCE, type: 'AppInstance' }])).toEqual([
            'App "pricing.herp.app": an app may not ship app configurations — the core alone writes them',
            'AppInstance "pricing.herp.app": an app may not ship appInstance configurations — the core alone writes them',
        ]);
    });

    it('still validates everything else the delivery holds', async () => {
        expect(await problemsOf([INSTANCE, priceType(), priceField, priceWidget()])).toEqual([
            'appInstance "pricing.herp.app": an app may not ship appInstance configurations — the core alone writes them',
        ]);
        expect(await problemsOf([INSTANCE, priceField, priceWidget('FieldWidgetType.aa00000000000000000000ff')])).toEqual([
            'appInstance "pricing.herp.app": an app may not ship appInstance configurations — the core alone writes them',
            expect.stringContaining('fieldWidget "priceWidget": Unknown widget type FieldWidgetType.aa00000000000000000000ff'),
            'fieldWidget "priceWidget" points at 1 unknown reference(s): FieldWidgetType.aa00000000000000000000ff',
        ]);
        await expect(validateAppConfigurations([priceType(), priceField, priceWidget()])).resolves.toBeUndefined();
    });

    // The rule is the descriptor's capture, not a list: a registered type a capture never ships is
    // refused before its schema is ever asked for.
    it('refuses every registered type a capture never ships', async () => {
        ConfigTypeRegistry.getInstance().resetForTests([...ConfigTypeRegistry.getInstance().list(), gizmo]);
        const delivered: Delivered = { _hid: 'Gizmo.aa0000000000000000000040', type: 'gizmo', bundle: BUNDLE_HID, name: 'probe' };
        expect(await problemsOf([delivered])).toEqual(['gizmo "probe": an app may not ship gizmo configurations — the core alone writes them']);
    });
});
