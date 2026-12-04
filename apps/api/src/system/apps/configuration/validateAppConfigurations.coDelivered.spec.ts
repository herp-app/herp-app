import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { DEPOT, DEPOT_APP, DEPOT_HIDS, INVOICING, LEDGER, dependentPackage } from '../../../../test/delivery/dependentPackage.js';
import { BILLING, FEATURE_APP, HIDS, SAFETY, SIDEBAR_LAYOUT, TRACKING, featurePackage, masterdataSeed } from '../../../../test/delivery/featurePackage.js';
import { unitFeatureOf } from '../../features/deliveryUnits.js';
import type { ICoDeliveredPackage } from '../../features/deliverySelection.js';
import type { ServiceConfiguration } from './appConfigurationGroups.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';

/**
 * @file Specs of validateAppConfigurations with the documents other apps deliver in the same run
 * before it (option `coDelivered`): a run that switches on features of another app validates that
 * app's part first and its own part with that part. Those documents count as on the instance: a
 * reference to one of them is known, an owner of them is the object a dock of the run adds to (over
 * the copy the instance has), and their fields and widget types are pending while the documents of
 * the run are built, those of a feature that is off included. They count as nothing more: a dock
 * of the run still places only what its own app delivers. The safety app (X) delivers the
 * versioned feature package, the depot app (A) the dependent package, on the masterdata seed.
 */

/** A placement of a field into a slot of the sidebar layout. */
function slot(slotId: string, field: string): Record<string, unknown> {
    return { slotId, element: { field: { fieldReference: field } } };
}

/** The documents of a package that a run of the core and these features delivers, in package order. */
function selectionOf(configurations: ReadonlyArray<ServiceConfiguration>, on: ReadonlyArray<string>): Array<ServiceConfiguration> {
    return configurations.filter((document) => {
        const feature = unitFeatureOf(document);
        return feature === undefined || on.includes(feature);
    });
}

/** A widget type that only billing of X ships, its app, and a widget of A on it. */
const INVOICE_TAG = 'FieldWidgetType.6b100ff10adaf957a90ea275';
const SAFETY_APP = 'App.6b100ff1209b865e84afd5f7';
const SHIPMENT_TAG = 'FieldWidget.6b100ff228688ddaf640c7f9';

/** Version 1 of X's package with a widget type of billing. */
function safetyWithWidgetType(): Array<ServiceConfiguration> {
    return [
        ...featurePackage('v1').configurations,
        {
            _hid: INVOICE_TAG, type: 'fieldWidgetType', bundle: SAFETY, feature: BILLING, name: 'invoiceTag', label: 'Invoice tag',
            widgetType: 'display', forFieldsOf: 'Field__string', source: { app: SAFETY_APP, entry: 'widgets/widgets.js', export: 'invoiceTag' },
        },
    ];
}

/** A widget of A on the widget type of billing, for its field shipmentNo, in the unit `feature`. */
function shipmentTag(feature?: string): ServiceConfiguration {
    return {
        _hid: SHIPMENT_TAG, type: 'fieldWidget', bundle: DEPOT, ...feature === undefined ? {} : { feature }, name: 'shipmentTag', label: 'Shipment tag',
        widgetType: INVOICE_TAG, forField: DEPOT_HIDS.shipmentNo, configuration: {},
    };
}

/** X's part of a run of A: the activation of the core and these features of X's whole package. */
function partOfX(whole: ReadonlyArray<ServiceConfiguration>, on: ReadonlyArray<string>): ICoDeliveredPackage {
    return { configurations: whole, selected: selectionOf(whole, on), ownBundle: SAFETY };
}

describe('validateAppConfigurations with what other apps of the run deliver (coDelivered)', () => {
    const tree = useDeliveryTree('validate-co-delivered');

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
    });

    /** X installed with the core and these features, as its install left the tree. */
    async function safetyInstalled(on: ReadonlyArray<string>): Promise<void> {
        const whole = featurePackage('v1').configurations;
        await tree.deliver(selectionOf(whole, on), FEATURE_APP, undefined, whole);
    }

    /** What the validation of A's selection says, with the whole package, and with what X delivers before it. */
    async function problemsOf(selected: Array<ServiceConfiguration>, whole: ReadonlyArray<ServiceConfiguration>, coDelivered?: ReadonlyArray<ICoDeliveredPackage>): Promise<Array<string>> {
        try {
            await validateAppConfigurations(selected, DEPOT, coDelivered === undefined ? { package: whole } : { package: whole, coDelivered });
            return [];
        } catch (e) {
            return (e instanceof Error ? e.message : String(e)).split('\n- ').slice(1);
        }
    }

    it('knows billing\'s field that A\'s form places, which only X\'s part of the run delivers', async () => {
        await safetyInstalled([TRACKING]);
        const whole = dependentPackage('a1').configurations;
        const selected = selectionOf(whole, [INVOICING, LEDGER]);

        expect(await problemsOf(selected, whole)).toEqual([`form "invoicingForm" points at 1 unknown reference(s): ${HIDS.invoiceNo}`]);
        expect(await problemsOf(selected, whole, [partOfX(featurePackage('v1').configurations, [TRACKING, BILLING])])).toEqual([]);
    });

    // A menu has no list to add to, so the dock goes into tracking's form, which X's part delivers.
    it('docks into an owner that only X\'s part of the run delivers', async () => {
        await safetyInstalled([]);
        const dock: ServiceConfiguration = {
            _hid: HIDS.trackingForm, type: 'form', bundle: SAFETY, name: 'trackingForm',
            layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('bottom', DEPOT_HIDS.shipmentNo)] }],
        };
        const whole = [...dependentPackage('a1').configurations, dock];
        const selected = selectionOf(whole, []);

        expect(await problemsOf(selected, whole)).toEqual([
            `form "trackingForm" is docked into, but this instance does not have it (${HIDS.trackingForm}) — install the app that delivers it first`,
        ]);
        expect(await problemsOf(selected, whole, [partOfX(featurePackage('v1').configurations, [TRACKING, BILLING])])).toEqual([]);
    });

    // What X's part brings counts as on the instance, nothing more: a dock still places only what
    // its own app delivers, whether billing is installed or comes with X's part.
    it('refuses a dock of A that places billing\'s field alike, with billing installed and with X\'s part', async () => {
        // ledger of a2 requires billing, and its dock into the own shipment also places billing's field.
        const whole = dependentPackage('a2').configurations.map((document) => (document._hid === DEPOT_HIDS.shipment && document.feature === LEDGER
            ? { ...document, fields: { ledgerNo: DEPOT_HIDS.ledgerNo, invoiceNo: HIDS.invoiceNo } }
            : document));
        const selected = selectionOf(whole, [LEDGER]);
        const line = `entity "shipment" places ${HIDS.invoiceNo}, which the app does not deliver in a bundle of its own — a dock places only what its app delivers`;

        await safetyInstalled([TRACKING]);
        expect(await problemsOf(selected, whole, [partOfX(featurePackage('v1').configurations, [TRACKING, BILLING])])).toEqual([line]);
        await safetyInstalled([TRACKING, BILLING]);
        expect(await problemsOf(selected, whole)).toEqual([line]);
    });

    it('builds a widget of A on a widget type that only billing of X ships', async () => {
        await safetyInstalled([TRACKING]);
        const whole = [...dependentPackage('a1').configurations, shipmentTag()];
        const selected = selectionOf(whole, []);

        expect(await problemsOf(selected, whole)).toEqual([
            `fieldWidget "shipmentTag": Unknown widget type ${INVOICE_TAG} for field [widgetType] in schema FieldWidget`,
            `fieldWidget "shipmentTag" points at 1 unknown reference(s): ${INVOICE_TAG}`,
        ]);
        expect(await problemsOf(selected, whole, [partOfX(safetyWithWidgetType(), [TRACKING, BILLING])])).toEqual([]);
    });

    // The owners of a feature that is off are built with the widget types the run delivers pending.
    // One whose references nobody knows gets no line; with X's part they are known, so a broken one
    // is named.
    it('builds the widgets of a feature of A that is off on the widget type of billing, and names a broken one', async () => {
        await safetyInstalled([TRACKING]);
        const good = [...dependentPackage('a1').configurations, shipmentTag(LEDGER)];
        // A widget for X's entity order, which is no field.
        const broken = [...dependentPackage('a1').configurations, { ...shipmentTag(LEDGER), forField: HIDS.order }];
        const partsOfX = [partOfX(safetyWithWidgetType(), [TRACKING, BILLING])];

        expect(await problemsOf(selectionOf(good, []), good, partsOfX)).toEqual([]);
        expect(await problemsOf(selectionOf(broken, []), broken)).toEqual([]);
        expect(await problemsOf(selectionOf(broken, []), broken, partsOfX))
            .toEqual([`fieldWidget "shipmentTag" of feature "ledger" (not selected): The reference to the type ${HIDS.order} is not allowed. for field [forField] in schema FieldWidget`]);
    });
});
