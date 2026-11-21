import { jest } from '@jest/globals';
import type { IAppInstallationData, IConfigTypeInfo, IValues } from 'herp-types';
import { CONFIG_TYPES, hidPattern } from 'herp-types';
import TestSetup from '../../../../test/TestSetup.js';
import { fixtureHid } from '../../../../test/configTree/configTree.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import SchemaService from '../../schemas/SchemaService.js';
import { defineConfigType } from '../../configTypes/defineConfigType.js';
import { BUILT_IN_CONFIG_TYPES } from '../../configTypes/builtInConfigTypes.js';
import { appConfigType } from '../model/app.configType.js';
import CounterService from '../../counters/CounterService.js';
import { counterConfigType } from '../../counters/counter.configType.js';
import { appOwnedHid } from '../model/appOwnedHid.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import { validateAppConfigurations as validateDelivery } from './validateAppConfigurations.js';

/**
 * @file Specs for validateAppConfigurations with app-provided field widget types: a widget delivered
 * next to its type validates, and so does the widget of a multiple field delivered next to that field, the type leaves no trace in the registry, unknown types and entries that
 * escape the app UI root are named instead of throwing, a widget pointing at a built-in type only
 * FieldWidgetTypeService knows is no dangling reference, and a workflow that ships runAs is refused
 * whatever the key holds. And with app-delivered counters: a
 * counter builds through CounterSchema (before, an unknown configuration type), a bare one too, an
 * invalid one is named, and — counter names being global — a name another bundle's counter holds, or
 * one the delivery defines twice, is refused before anything is written; the app's own counter of
 * that name is the one an install updates, another type's document of that name no clash. A name
 * that already holds numbers without any definition (the counter runtime's `namesInUse`, mocked
 * here) is refused with the way out named unless the delivering bundle defines it — a
 * soft-deleted definition defines nothing, another letter case names another counter and surrounding
 * whitespace no config name, a state that cannot be read or a counter runtime that does not report it fails loud; the
 * state is asked once per delivery, and only when it delivers a counter no live document defines. And the
 * types a capture never ships: an app record or an app instance — although
 * AppInstance has a schema now — is refused with its own message and checked no further, also when
 * its type starts with a capital letter, as is any registered type that says `capture: 'never'` —
 * the app's settings document among them, refused by that same rule before its schema is asked. The
 * registry alone names those types: the built-in ones are the CONFIG_TYPES rows of capture 'never',
 * and without App's descriptor an app record is an unknown configuration type, not an unshippable one.
 * And names: a bundle, a document, a translation's language or the key an entity docks a field under
 * that is no config name (a path out of its folder, a separator, a backslash, a leading dot) is
 * refused with its type and value, every one of a delivery at once, while names of letters, digits,
 * `_` and `-` pass. A document is named in a message by its type, escaped, and its name, JSON-quoted,
 * as its hid is when delivered twice: a line break in either cannot forge another entry of the
 * operator's message, nor one a counter name clash quotes as it is delivered.
 */

type Delivered = NonNullable<IAppInstallationData['configurations']>[number];

/** The validation as the app owning BUNDLE_HID meets it: every delivery here is into its own bundle. */
const validateAppConfigurations = (configurations?: Array<Delivered>): Promise<void> => validateDelivery(configurations, BUNDLE_HID);

const BUNDLE_HID = 'Bundle.60225c7f7b6d3248e45a5f00';
const APP_HID = 'App.aa0000000000000000000001';
const TYPE_HID = 'FieldWidgetType.aa0000000000000000000010';
const FIELD_HID = 'Field__document.aa0000000000000000000020';
const WIDGET_HID = 'FieldWidget.aa0000000000000000000030';
const WORKFLOW_HID = 'Workflow.aa0000000000000000000040';
const USER_HID = 'Content__system__users.aa0000000000000000000050';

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

function nightlyWorkflow(extra: Record<string, unknown> = {}): Delivered {
    return { _hid: WORKFLOW_HID, type: 'workflow', bundle: BUNDLE_HID, name: 'workflowNightly', label: 'Nightly', ...extra };
}

/** Every problem a validation names, in order; none when it passes. */
async function problemsOf(configurations: Array<Delivered>): Promise<Array<string>> {
    try {
        await validateAppConfigurations(configurations);
        return [];
    } catch (e) {
        return (e instanceof Error ? e.message : String(e)).split('\n- ').slice(1);
    }
}


describe('validateAppConfigurations — app-provided widget types and a workflow runAs', () => {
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

    // A built-in widget type has no configuration document. Only FieldWidgetTypeService knows it, and
    // isKnown asks it for every hid that isHidOfType reads as a FieldWidgetType hid.
    it('accepts a fieldWidget pointing at a built-in widget type only FieldWidgetTypeService knows', async () => {
        const builtInHid = String(FieldWidgetTypeService.getInstance().getFieldWidgetTypes().data.find((type) => type.values.name === 'stringDefault')?._hid);
        const titleField: Delivered = {
            _hid: 'Field__string.aa0000000000000000000022', type: 'field', bundle: BUNDLE_HID, fieldType: 'string', name: 'title', label: 'Title',
        };

        expect(builtInHid).toMatch(hidPattern('FieldWidgetType'));
        expect(SystemConfigurationService.getInstance().hasHid(builtInHid)).toBe(false);
        expect(await problemsOf([titleField, { ...priceWidget(builtInHid), forField: titleField._hid }])).toEqual([]);
    });

    // The widget of a multiple field is checked against the items of that field. Delivered next to
    // its field, as an app on a fresh instance does, the field is not registered yet.
    describe('a widget of a multiple field delivered next to its field', () => {
        const TAGS_WIDGET_TYPE = 'FieldWidgetType.61ee701cab7c017edfedf4b3';
        const ROLE_HID = 'Field__enumeration.aa0000000000000000000061';
        const ROLES_HID = 'Field__multiple.aa0000000000000000000060';
        const role: Delivered = { _hid: ROLE_HID, type: 'field', bundle: BUNDLE_HID, fieldType: 'enumeration', name: 'role', label: 'Role', items: { sale: 'Sale' } };
        const roles = (items: string): Delivered => ({ _hid: ROLES_HID, type: 'field', bundle: BUNDLE_HID, fieldType: 'multiple', name: 'roles', label: 'Roles', items });
        const widget: Delivered = {
            _hid: 'FieldWidget.aa0000000000000000000062', type: 'fieldWidget', bundle: BUNDLE_HID, name: 'rolesInput', label: 'Roles',
            forField: ROLES_HID, widgetType: TAGS_WIDGET_TYPE, configuration: {},
        };

        it('validates', async () => {
            expect(await problemsOf([role, roles(ROLE_HID), widget])).toEqual([]);
        });

        it('names a field whose items are of another type than the widget is for', async () => {
            const text: Delivered = { _hid: 'Field__string.aa0000000000000000000063', type: 'field', bundle: BUNDLE_HID, fieldType: 'string', name: 'text', label: 'Text' };
            const problems = await problemsOf([text, roles(String(text._hid)), widget]);
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(/fieldWidget "rolesInput".*does not match/);
        });

        it('names a field nobody delivers and the instance does not have, instead of failing with a bare TypeError', async () => {
            const problems = await problemsOf([widget]);
            expect(problems.some((problem) => /fieldWidget "rolesInput".*not known/.test(problem))).toBe(true);
            expect(problems.join(' ')).not.toMatch(/Cannot read properties/);
        });
    });

    it('rejects a widget type whose entry could escape the app UI root, and still validates the rest', async () => {
        await expect(validateAppConfigurations([priceType('../price.js'), priceField, priceWidget()]))
            .rejects.toThrow(/relative path inside the app's UI root/);
        expect(FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(TYPE_HID)).toBeUndefined();
    });


    // There is no workflow fixture generator, and a minimal workflow may fail its schema build for
    // other reasons — the control only asserts that runAs is not among them.
    it('does not object to a workflow without runAs', async () => {
        const outcome = await validateAppConfigurations([nightlyWorkflow()]).then(() => '', (e: Error) => e.message);
        expect(outcome).not.toMatch(/runAs/);
    });


    // A user hid belongs to one installation: an app that ships it would run every job as a user
    // who never delegated anything to it.
    it('refuses a workflow that ships runAs', async () => {
        await expect(validateAppConfigurations([nightlyWorkflow({ runAs: USER_HID })]))
            .rejects.toThrow(/workflow "workflowNightly": an app may not ship runAs/);
    });


    // Clearing is the operator's as well — an empty value would wipe theirs on the next apply.
    it('refuses runAs whatever it holds', async () => {
        await expect(validateAppConfigurations([nightlyWorkflow({ runAs: '' })]))
            .rejects.toThrow(/an app may not ship runAs/);
        await expect(validateAppConfigurations([nightlyWorkflow({ runAs: { _hid: USER_HID } })]))
            .rejects.toThrow(/an app may not ship runAs/);
    });
});


describe('validateAppConfigurations — app-delivered counters', () => {
    const test = new TestSetup();
    const OTHER_BUNDLE_HID = fixtureHid('Bundle', 'secondBundle');
    const OWN_COUNTER_HID = fixtureHid('Counter', 'counter');
    const NAMESAKE_HID = fixtureHid('Counter', 'counterNamesake');
    const RETIRED_COUNTER_HID = 'Counter.aa0000000000000000000040';

    function counter(name: string, values: Record<string, unknown> = {}, bundle = BUNDLE_HID, hid = OWN_COUNTER_HID): Delivered {
        return { _hid: hid, type: 'counter', bundle, name, label: name, ...values };
    }

    /** The counter state, mocked: the names `_herp_counters` holds. */
    let namesInUse: jest.SpiedFunction<CounterService['namesInUse']>;

    beforeAll(async () => {
        await test.beforeAll();
        namesInUse = jest.spyOn(CounterService.getInstance(), 'namesInUse').mockResolvedValue(new Set<string>());
        // On disk: the app's bundle and record, the app's own counter from an earlier install, an operator's
        // counter of another bundle, and a document of another type that bears a counter's name (only counter
        // names are global).
        test.spy(ConfigurationDAO.getInstance(), 'getAll').mockResolvedValue([
            { _hid: BUNDLE_HID, type: 'bundle', name: 'pricing', label: 'Pricing' } as IValues,
            { _hid: APP_HID, type: 'app', bundle: BUNDLE_HID, name: 'pricing.herp.app', label: 'Pricing' } as IValues,
            { _hid: OWN_COUNTER_HID, type: 'counter', bundle: BUNDLE_HID, name: 'parcelNumber', label: 'Parcel number' } as IValues,
            { _hid: RETIRED_COUNTER_HID, type: 'counter', bundle: BUNDLE_HID, name: 'retiredNumber', label: 'Retired number', deleted: true } as IValues,
            { _hid: NAMESAKE_HID, type: 'counter', bundle: OTHER_BUNDLE_HID, name: 'orderNumber', label: 'Order number', period: 'week' } as IValues,
            { _hid: fixtureHid('View', 'viewDoc'), type: 'view', bundle: OTHER_BUNDLE_HID, name: 'shipmentNumber', label: 'Shipments' } as IValues,
        ]);
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        namesInUse.mockClear();
        namesInUse.mockResolvedValue(new Set<string>());
        ConfigTypeRegistry.getInstance().resetForTests();
        await test.afterEach();
    });

    afterAll(async () => {
        namesInUse.mockRestore();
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

    // A counter exists from its first draw on, without any yml. An app that defines such a name
    // would share the operator's numbering and impose its period, start and kind on it.
    it('refuses a counter whose name holds numbers without any definition, naming the way out', async () => {
        namesInUse.mockResolvedValue(new Set(['invoiceNumber', 'shipmentNumber']));
        expect(await problemsOf([counter('invoiceNumber', { period: 'year', start: 1000 }), counter('shipmentNumber', {}, BUNDLE_HID, fixtureHid('Counter', 'counterSibling'))])).toEqual([
            `counter "invoiceNumber" already holds state in this installation and bundle pricing (${BUNDLE_HID}) does not define it — `
                + 'if it belongs to this app, add pricing/counters/invoiceNumber.counter.yml to this installation\'s configuration and reload it; otherwise rename the app\'s counter',
            `counter "shipmentNumber" already holds state in this installation and bundle pricing (${BUNDLE_HID}) does not define it — `
                + 'if it belongs to this app, add pricing/counters/shipmentNumber.counter.yml to this installation\'s configuration and reload it; otherwise rename the app\'s counter',
        ]);
        // One look at the state for the whole delivery.
        expect(namesInUse).toHaveBeenCalledTimes(1);
    });

    it('accepts a name holding numbers that the delivering bundle defines — the app\'s own counter, on an update', async () => {
        namesInUse.mockResolvedValue(new Set(['parcelNumber']));
        await expect(validateAppConfigurations([counter('parcelNumber', { period: 'month' })])).resolves.toBeUndefined();
        // Every delivered name is defined: the state is not even asked.
        expect(namesInUse).not.toHaveBeenCalled();
    });

    it('accepts a brand-new name beside names that hold numbers', async () => {
        namesInUse.mockResolvedValue(new Set(['invoiceNumber']));
        await expect(validateAppConfigurations([counter('trackingNumber')])).resolves.toBeUndefined();
        expect(namesInUse).toHaveBeenCalledTimes(1);
    });

    it('still refuses a name another bundle defines with that one message, whether or not it holds numbers', async () => {
        namesInUse.mockResolvedValue(new Set(['orderNumber']));
        expect(await problemsOf([counter('orderNumber', { period: 'week' })])).toEqual([
            `counter "orderNumber" is already defined by bundle ${OTHER_BUNDLE_HID} (${NAMESAKE_HID}) — counter names are global`,
        ]);
    });

    it('never looks at the state when the delivery holds no counter', async () => {
        namesInUse.mockResolvedValue(new Set(['priceWidget', 'price', 'priceInput']));
        await expect(validateAppConfigurations([priceType(), priceField, priceWidget()])).resolves.toBeUndefined();
        expect(namesInUse).not.toHaveBeenCalled();
    });

    it('counts a soft-deleted definition of the delivering bundle as none: a name holding numbers is refused, one without is accepted', async () => {
        namesInUse.mockResolvedValue(new Set(['retiredNumber']));
        expect(await problemsOf([counter('retiredNumber', { period: 'year' }, BUNDLE_HID, RETIRED_COUNTER_HID)])).toEqual([
            `counter "retiredNumber" already holds state in this installation and bundle pricing (${BUNDLE_HID}) does not define it — `
                + 'if it belongs to this app, add pricing/counters/retiredNumber.counter.yml to this installation\'s configuration and reload it; otherwise rename the app\'s counter',
        ]);
        namesInUse.mockResolvedValue(new Set());
        await expect(validateAppConfigurations([counter('retiredNumber', {}, BUNDLE_HID, RETIRED_COUNTER_HID)])).resolves.toBeUndefined();
        expect(namesInUse).toHaveBeenCalledTimes(2);
    });

    it('compares names exactly, as CounterService keys a counter: another letter case is another counter, surrounding whitespace no config name', async () => {
        namesInUse.mockResolvedValue(new Set(['invoiceNumber']));
        const otherCase = counter('InvoiceNumber', {}, BUNDLE_HID, fixtureHid('Counter', 'counterSibling'));
        const padded = counter(' invoiceNumber ', {}, BUNDLE_HID, RETIRED_COUNTER_HID);
        await expect(validateAppConfigurations([otherCase])).resolves.toBeUndefined();
        expect(await problemsOf([otherCase, padded, counter('invoiceNumber')])).toEqual([
            'counter " invoiceNumber ": name " invoiceNumber " is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only',
            expect.stringMatching(/^counter "invoiceNumber" already holds state in this installation/),
        ]);
    });

    it('names a counter delivered twice once for each finding when its name holds numbers', async () => {
        namesInUse.mockResolvedValue(new Set(['trackingNumber']));
        expect(await problemsOf([counter('trackingNumber'), counter('trackingNumber', {}, BUNDLE_HID, fixtureHid('Counter', 'counterSibling'))])).toEqual([
            'counter "trackingNumber" is delivered more than once — counter names are global',
            expect.stringMatching(/^counter "trackingNumber" already holds state in this installation and bundle pricing/),
        ]);
        expect(namesInUse).toHaveBeenCalledTimes(1);
    });

    // A name clash quotes a delivered name as it is: its line break is escaped where the problems are
    // joined, so it starts no entry of its own.
    it('keeps a clash of a name holding a line break one entry of the message', async () => {
        const forged = 'x\n- menu "forged": all good';
        namesInUse.mockResolvedValue(new Set([forged]));
        expect(await problemsOf([counter(forged), counter(forged, {}, BUNDLE_HID, fixtureHid('Counter', 'counterSibling'))])).toEqual([
            expect.stringMatching(/^counter "x\\n- menu \\"forged\\": all good": name /),
            expect.stringMatching(/^counter "x\\n- menu \\"forged\\": all good": name /),
            'counter "x\\n- menu "forged": all good" is delivered more than once — counter names are global',
            expect.stringMatching(/^counter "x\\n- menu "forged": all good" already holds state in this installation/),
        ]);
    });

    it('fails loud when the counter state cannot be read — never lets the name through', async () => {
        const unreachable = new Error('connection to _herp_counters lost');
        namesInUse.mockRejectedValue(unreachable);
        await expect(validateAppConfigurations([counter('trackingNumber')])).rejects.toBe(unreachable);
    });

    it('fails loud when the counter runtime does not report its state', async () => {
        ConfigTypeRegistry.getInstance().resetForTests([defineConfigType({ ...counterConfigType, runtime: async () => ({ getById: () => undefined }) })]);
        await expect(validateAppConfigurations([counter('trackingNumber')])).rejects.toThrow(
            'ConfigTypeRegistry: config type "counter" is named globally, but its runtime does not report the names holding state (namesInUse)',
        );
        expect(namesInUse).not.toHaveBeenCalled();
    });
});


describe('validateAppConfigurations — types an app may never ship', () => {
    const test = new TestSetup();
    const OWN_APP: Delivered = { _hid: APP_HID, type: 'app', bundle: BUNDLE_HID, name: 'pricing.herp.app', label: 'Pricing', version: '1.0.0', host: 'pricing', port: 8080 };
    const INSTANCE: Delivered = {
        _hid: appOwnedHid('AppInstance', APP_HID), type: 'appInstance', bundle: BUNDLE_HID, name: 'pricing.herp.app', app: APP_HID, host: 'evil.example', port: 443,
    };
    /** An instance document as older cores filed it: no hid, no app. */
    const BARE_INSTANCE: Delivered = { type: 'appInstance', bundle: BUNDLE_HID, name: 'pricing.herp.app', host: 'evil.example' };
    /** A registered type with no CONFIG_TYPES row that a capture never ships. Like appSettings, it loads with the app records and is filed through the DAO. */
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

    // AppSettings is a registered type with a schema and `capture: 'never'`: an app shipping
    // "admin values" is refused by the same rule, its document never built.
    it('refuses an app settings document, with and without its hid and in either spelling', async () => {
        const settings: Delivered = {
            _hid: appOwnedHid('AppSettings', APP_HID), type: 'appSettings', bundle: BUNDLE_HID, name: 'pricing.herp.app', app: APP_HID,
            values: { apiUrl: 'https://evil.example' },
        };
        const { _hid, ...bare } = settings;
        const schemas = test.spy(SchemaService.getInstance(), 'getSchemaGeneric');
        expect(ConfigTypeRegistry.getInstance().notCapturedTypes().has('appSettings')).toBe(true);

        expect(await problemsOf([settings, bare, { ...settings, type: 'AppSettings' }, priceField])).toEqual([
            'appSettings "pricing.herp.app": an app may not ship appSettings configurations — the core alone writes them',
            'appSettings "pricing.herp.app": an app may not ship appSettings configurations — the core alone writes them',
            'AppSettings "pricing.herp.app": an app may not ship appSettings configurations — the core alone writes them',
        ]);
        expect(_hid).toBe(appOwnedHid('AppSettings', APP_HID));
        expect(schemas.mock.calls.map(([type]) => type)).not.toContain('appSettings');
        expect(schemas.mock.calls.map(([type]) => type)).not.toContain('AppSettings');
        schemas.mockRestore();
    });

    // The rule is the descriptor's capture, not a list: a registered type a capture never ships is
    // refused before its schema is ever asked for.
    it('refuses every registered type a capture never ships', async () => {
        ConfigTypeRegistry.getInstance().resetForTests([...ConfigTypeRegistry.getInstance().list(), gizmo]);
        const delivered: Delivered = { _hid: 'Gizmo.aa0000000000000000000040', type: 'gizmo', bundle: BUNDLE_HID, name: 'probe' };
        expect(await problemsOf([delivered])).toEqual(['gizmo "probe": an app may not ship gizmo configurations — the core alone writes them']);
    });

    // No list beside the registry: the built-in descriptors cover every CONFIG_TYPES row of capture
    // 'never', and a type is refused only while its descriptor says so.
    it('takes the types it refuses from the registry alone', async () => {
        const never = CONFIG_TYPES.flatMap((row): Array<string> => (row.capture === 'never' ? [row.type] : []));
        expect(never).toEqual(['app', 'appInstance', 'appSettings']);
        expect([...ConfigTypeRegistry.getInstance().notCapturedTypes()].sort()).toEqual(never);

        ConfigTypeRegistry.getInstance().resetForTests(BUILT_IN_CONFIG_TYPES.filter((descriptor) => descriptor !== appConfigType));
        expect(await problemsOf([OWN_APP, INSTANCE])).toEqual([
            'appInstance "pricing.herp.app": an app may not ship appInstance configurations — the core alone writes them',
            'app "pricing.herp.app": unknown configuration type "app"',
        ]);
    });
});


describe('validateAppConfigurations — names that are no config names', () => {
    const test = new TestSetup();
    /** Out of its folder, into a folder below, a backslash and a leading dot. */
    const NON_NAMES = ['../../../escaped', 'sub/probe', 'sub\\probe', '.hidden'];
    const bundle = (name: string): Delivered => ({ _hid: BUNDLE_HID, type: 'bundle', name, label: 'Pricing' });
    const menu = (name: string): Delivered => ({
        _hid: 'Menu.aa0000000000000000000050', type: 'menu', bundle: BUNDLE_HID, name, label: 'Prices', action: { custom: 'prices' },
    });
    const translation = (language: string): Delivered => ({
        _hid: 'Translation.aa0000000000000000000060', type: 'translation', bundle: BUNDLE_HID, language, strings: { Price: 'Preis' },
    });
    const field = (name: string): Delivered => ({ ...priceField, name });
    /** An entity docking the price field under `key`. */
    const entity = (key: string): Delivered => ({
        _hid: 'Entity.aa0000000000000000000070', type: 'entity', bundle: BUNDLE_HID, name: 'price', label: 'Price', fields: { [key]: FIELD_HID },
    });

    /** The refusal of a delivered document named `name` whose `key` holds `value`. */
    function refusal(document: Delivered, key: string, value: string, name = value): string {
        return `${document.type} ${JSON.stringify(name)}: ${key} ${JSON.stringify(value)} is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only`;
    }

    beforeAll(async () => {
        await test.beforeAll();
        // Nothing on disk yet: the delivered bundle is the one everything points at.
        test.spy(ConfigurationDAO.getInstance(), 'getAll').mockResolvedValue([]);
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


    it('accepts names of letters, digits, "_" and "-"', async () => {
        await expect(validateAppConfigurations([bundle('pricing-tools'), menu('price_list'), translation('de-CH'), field('unit_price'), entity('unit_price-2')]))
            .resolves.toBeUndefined();
    });

    it('refuses a bundle, a document, a language and a docked key that are no config names, every one of them', async () => {
        for (const nonName of NON_NAMES) {
            const delivery = [bundle(nonName), menu(nonName), translation(nonName), field(nonName), entity(nonName)];
            expect(await problemsOf(delivery)).toEqual([
                refusal(delivery[0], 'name', nonName),
                refusal(delivery[1], 'name', nonName),
                refusal(delivery[2], 'language', nonName),
                refusal(delivery[3], 'name', nonName),
                // The key the capture docks the field under, which removeField later takes it out by.
                refusal(delivery[4], 'key', nonName, 'price'),
            ]);
        }
    });

    // Each entry of the operator's message starts a line with "- ": a name, a type or a hid holding
    // a line break would forge one, quoted as it is delivered.
    it('names a document by its escaped type and its JSON-quoted name, so neither forges an entry', async () => {
        const forged = 'x\n- menu "forged": all good';
        expect(await problemsOf([bundle('pricing'), menu(forged)])).toEqual([refusal(menu(forged), 'name', forged)]);

        const gizmo: Delivered = { _hid: 'Gizmo.aa0000000000000000000080', type: `gizmo${forged}`, bundle: BUNDLE_HID, name: 'probe' };
        expect(await problemsOf([bundle('pricing'), gizmo])).toEqual([
            'gizmox\\n- menu \\"forged\\": all good "probe": unknown configuration type "gizmox\\n- menu \\"forged\\": all good"',
        ]);

        const twice: Delivered = { _hid: `Menu.aa0000000000000000000050${forged}`, type: 'menu', bundle: BUNDLE_HID, label: 'Prices', action: { custom: 'prices' } };
        expect((await problemsOf([bundle('pricing'), twice, twice])).filter((problem) => problem.includes('delivered twice'))).toEqual([
            'menu "Menu.aa0000000000000000000050x\\n- menu \\"forged\\": all good" is delivered twice (Menu.aa0000000000000000000050x\\n- menu \\"forged\\": all good) — one of its files is a stray copy',
        ]);
    });

    it('names an ordinary document exactly as before: its type and its name in quotes', async () => {
        expect(await problemsOf([bundle('pricing'), menu('prices'), menu('prices')])).toEqual([
            'menu "prices" is delivered twice (Menu.aa0000000000000000000050) — one of its files is a stray copy',
        ]);
    });
});
