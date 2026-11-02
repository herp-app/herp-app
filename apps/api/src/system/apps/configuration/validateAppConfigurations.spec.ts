import type { IAppInstallationData, IValues } from 'herp-types';
import TestSetup from '../../../../test/TestSetup.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';

/**
 * @file Specs for validateAppConfigurations with app-provided field widget types: a widget delivered
 * next to its type validates, the type leaves no trace in the registry, unknown types and entries that
 * escape the app UI root are named instead of throwing, and a workflow that ships runAs is refused
 * whatever the key holds.
 */

type Delivered = NonNullable<IAppInstallationData['configurations']>[number];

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


describe('validateAppConfigurations', () => {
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
