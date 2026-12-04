import * as yaml from 'js-yaml';
import { DEPOT, DEPOT_HIDS, INVOICING, LEDGER, dependentPackage } from '../../../test/delivery/dependentPackage.js';
import {
    BILLING, HIDS, MASTERDATA, SAFETY, SHIPPING_BUNDLE, SIDEBAR_LAYOUT, TRACKING, featurePackage, masterdataSeed, shippingPackage, withRequires, withoutOwnDocks,
} from '../../../test/delivery/featurePackage.js';
import { UnitNames, deliveryUnitsOf, type DeliveredDocument } from './deliveryUnits.js';
import { allowedUnitsOf, requirementSourceOf } from './requirementGraph.js';
import { needsTheInstance, pointsOutside, strictReferenceProblems } from './strictReferences.js';
import { unitIndexOf } from './unitIndex.js';

/**
 * @file Specs of the strict reference check (strictReferences.ts). Every document of the whole
 * package but a translation, whatever a run selects, may point at and dock into only what its unit
 * may reach: itself, the core of its bundle, and what it requires, transitively (allowedUnitsOf).
 * The core never points at a feature of its own bundle. Any other reach into a unit it does not
 * require gets a line that names what to add to its requires, also from a second bundle of the
 * package into the first. One line per document and target unit, with its exact words. A system
 * object and a hid nobody holds give no line. The core docking into a feature of its bundle keeps
 * the one line of the unit model. Also the rule when a plan reads the instance at all
 * (pointsOutside, needsTheInstance), in which the record of the app the package belongs to is its
 * own.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
/** A form of the core of safety, a field nobody holds and a field of the system bundle (hids from `herp-cli hid`). */
const CORE_FORM = 'Form.6b0fefdcf5ed4a0d152238d3';
const NOBODYS_FIELD = 'Field__string.6b0fefdc14381424e9d43b83';
const SYSTEM_FIELD = 'Field__string.6b0fefdcb638b4d3613dfdf8';
/** A menu of shipping, its action block and a feature of shipping (hids from `herp-cli hid`). */
const CARRIERS_MENU = 'Menu.6b0fefdcb77e165440eabcda';
const CARRIERS_ACTION = 'Field_block_619f681c87672b759323153f_custom.6b0fefdd6b2bf83c6dd366a3';
const LABELS_FEATURE = 'Feature.6b0fefdd3667877dc179bdda';
/** An English translation of the core of safety (hid from `herp-cli hid`). */
const CORE_TRANSLATION = 'Translation.6b0fefdd1d25f6459954e123';
/** A second bundle the safety package ships, and an entity of it (hids from `herp-cli hid`). */
const SECOND_BUNDLE = 'Bundle.6b1049dc715ccdbe7dc2fa21';
const SECOND_ENTITY = 'Entity.6b1049dc22d7a2b9ff91cb3b';

/** The system objects as the core knows them here: the system bundle and the sidebar layout. */
const SYSTEM_HIDS: ReadonlySet<string> = new Set([SYSTEM_BUNDLE, SIDEBAR_LAYOUT]);

function isSystem(hid: string): boolean {
    return SYSTEM_HIDS.has(hid);
}

/** A placement of a field into a slot of the sidebar layout. */
function slot(slotId: string, field: string): Record<string, unknown> {
    return { slotId, element: { field: { fieldReference: field } } };
}

/** The masterdata seed as the tree holds it. */
function masterdataTree(): Array<DeliveredDocument> {
    return Object.values(masterdataSeed()).map((content) => yaml.load(content) as DeliveredDocument);
}

/** The tree after an install of safety v1 with tracking and billing, next to masterdata: each object once. */
function safetyTree(): Array<DeliveredDocument> {
    const owners = withoutOwnDocks(featurePackage('v1').configurations, SAFETY).filter((document) => document.bundle !== MASTERDATA);
    return [...masterdataTree(), ...owners];
}

/** The lines of the strict check of a package of the app whose manifest names `ownBundle`, on a tree. */
function strictOf(whole: ReadonlyArray<DeliveredDocument>, ownBundle: string, tree: ReadonlyArray<DeliveredDocument>): Array<string> {
    const source = requirementSourceOf({ packages: [whole], documents: tree });
    return strictReferenceProblems({
        whole,
        ownBundle,
        names: new UnitNames(whole, tree),
        index: unitIndexOf({ packages: [{ configurations: whole, ownBundle }], documents: tree, isSystem }),
        allowedUnitsOf: (unit) => allowedUnitsOf(unit, source),
    });
}

/** The lines of the strict check of a version of the safety package on the masterdata seed. */
function safetyStrict(whole: ReadonlyArray<DeliveredDocument>, tree: ReadonlyArray<DeliveredDocument> = masterdataTree()): Array<string> {
    return strictOf(whole, SAFETY, tree);
}

/** A form of the core of safety on its entity order that places the given fields. */
function coreForm(...fields: Array<string>): DeliveredDocument {
    return {
        _hid: CORE_FORM, type: 'form', bundle: SAFETY, name: 'coreForm', label: 'Core', entity: HIDS.order,
        layouts: [{ layout: SIDEBAR_LAYOUT, slots: fields.map((field, index) => slot(`slot${index}`, field)) }],
    };
}

const CORE_NEVER_ON_OWN_FEATURE = 'the core never builds on a feature of its bundle';

describe('strictReferenceProblems', () => {
    it('finds nothing in the versions of the feature package, which require what they reach', () => {
        for (const version of ['v1', 'v2', 'v3'] as const) {
            expect({ version, lines: safetyStrict(featurePackage(version).configurations) }).toEqual({ version, lines: [] });
        }
    });

    it('refuses a form of the core that places a field of an own feature, also with that feature on the instance', () => {
        const whole = [...featurePackage('v1').configurations, coreForm(HIDS.note, HIDS.invoiceNo)];
        const line = `form "coreForm" of the core of "safety" points at feature "billing" (${HIDS.invoiceNo}) — ${CORE_NEVER_ON_OWN_FEATURE}`;

        expect(safetyStrict(whole)).toEqual([line]);
        expect(safetyStrict(whole, safetyTree())).toEqual([line]);
    });

    it('refuses a menu of the core below a menu of an own feature', () => {
        const whole = featurePackage('v1').configurations.map((document) => (document._hid === HIDS.ordersMenu ? { ...document, parent: HIDS.billingMenu } : document));

        expect(safetyStrict(whole)).toEqual([`menu "orders" of the core of "safety" points at feature "billing" (${HIDS.billingMenu}) — ${CORE_NEVER_ON_OWN_FEATURE}`]);
    });

    it('refuses a dock of billing into the form of tracking without requires, and lets it through with them', () => {
        const whole = withRequires(featurePackage('v1').configurations, BILLING, []);

        expect(safetyStrict(whole)).toEqual([
            `form "trackingForm" of feature "billing" docks into feature "tracking" (${HIDS.trackingForm}), which feature "billing" does not require — `
            + `add {bundle: ${SAFETY}, feature: ${TRACKING}} to its requires`,
        ]);
        expect(safetyStrict(featurePackage('v1').configurations)).toEqual([]);
    });

    it('refuses the dock of tracking into masterdata unless tracking or the core of its bundle requires masterdata', () => {
        const without = withRequires(featurePackage('v1').configurations, TRACKING, []);

        expect(safetyStrict(without)).toEqual([
            `entity "product" of feature "tracking" docks into the core of "masterdata" (${HIDS.product}), which feature "tracking" does not require — `
            + `add {bundle: ${MASTERDATA}} to its requires`,
        ]);
        expect(safetyStrict(withRequires(without, SAFETY, [{ bundle: MASTERDATA, label: 'Masterdata' }]))).toEqual([]);
    });

    it('names a document once per target unit, with every hid it reaches there, and docks into before points at', () => {
        const form = { ...coreForm(HIDS.title), entity: HIDS.product };
        const dock = {
            _hid: HIDS.productForm, type: 'form', bundle: MASTERDATA, name: 'productForm',
            layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('right', HIDS.note), slot('left', HIDS.title)] }],
        };

        expect(safetyStrict([...featurePackage('v1').configurations, form, dock])).toEqual([
            `form "coreForm" of the core of "safety" points at the core of "masterdata" (${HIDS.product}, ${HIDS.title}), which the core of "safety" does not require — `
            + `add {bundle: ${MASTERDATA}} to its requires`,
            `form "productForm" of the core of "safety" docks into the core of "masterdata" (${HIDS.productForm}, ${HIDS.title}), which the core of "safety" does not require — `
            + `add {bundle: ${MASTERDATA}} to its requires`,
        ]);
    });

    it('gives the core docking into a feature of its bundle only the line of the unit model', () => {
        const dock = { _hid: HIDS.trackingForm, type: 'form', bundle: SAFETY, name: 'trackingForm', layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('top', HIDS.note)] }] };
        const whole = [...featurePackage('v1').configurations, dock];

        expect(safetyStrict(whole)).toEqual([]);
        expect(deliveryUnitsOf(whole, SAFETY).problems).toEqual([
            `form "trackingForm": the core of "safety" docks into feature "tracking", which owns it (${HIDS.trackingForm}) — ${CORE_NEVER_ON_OWN_FEATURE}`,
        ]);
    });

    it('gives no line for a hid nobody holds and for a system object', () => {
        const systemField = { _hid: SYSTEM_FIELD, type: 'field', bundle: SYSTEM_BUNDLE, fieldType: 'string', name: 'remark' };
        const whole = [...featurePackage('v1').configurations, coreForm(NOBODYS_FIELD, SYSTEM_FIELD)];

        expect(safetyStrict(whole, [...masterdataTree(), systemField])).toEqual([]);
    });

    it('checks the whole package, an off feature and a feature marked deleted on the instance alike', () => {
        const whole = withRequires(featurePackage('v1').configurations, BILLING, []);
        const deletedBilling = safetyTree().map((document) => (document._hid === BILLING ? { ...document, deleted: true } : document));
        const line = `form "trackingForm" of feature "billing" docks into feature "tracking" (${HIDS.trackingForm}), which feature "billing" does not require — `
            + `add {bundle: ${SAFETY}, feature: ${TRACKING}} to its requires`;

        expect(safetyStrict(whole)).toEqual([line]);
        expect(safetyStrict(whole, deletedBilling)).toEqual([line]);
    });

    // Each bundle a package ships is a unit of its own: the second one requires the first before
    // its objects point into it, as it would require the bundle of another app.
    it('refuses a reference from a second own bundle into the first one it does not require, and lets it through with requires', () => {
        const second = { _hid: SECOND_BUNDLE, type: 'bundle', name: 'second', label: 'Second' };
        const entity = { _hid: SECOND_ENTITY, type: 'entity', bundle: SECOND_BUNDLE, name: 'remarks', fields: { note: HIDS.note } };
        const whole = [...featurePackage('v1').configurations, second, entity];

        expect(safetyStrict(whole)).toEqual([
            `entity "remarks" of the core of "second" points at the core of "safety" (${HIDS.note}), which the core of "second" does not require — `
            + `add {bundle: ${SAFETY}} to its requires`,
        ]);
        expect(safetyStrict(withRequires(whole, SECOND_BUNDLE, [{ bundle: SAFETY, label: 'Safety net' }]))).toEqual([]);
    });

    it('skips a translation, and the bundle, the feature and the requires that place a document', () => {
        // A translation of the core whose text holds a hid of billing: checked, it would be refused,
        // as the core never points at a feature of its own bundle.
        const translation = { _hid: CORE_TRANSLATION, type: 'translation', bundle: SAFETY, language: 'en', strings: { Invoice: HIDS.invoiceNo } };

        expect(safetyStrict([...featurePackage('v1').configurations, translation])).toEqual([]);
    });

    describe('the dependent package', () => {
        const depotStrict = (whole: ReadonlyArray<DeliveredDocument>): Array<string> => strictOf(whole, DEPOT, safetyTree());

        it('lets every unit of a1 reach what it requires, transitively, and the core of its own bundle', () => {
            expect(depotStrict(dependentPackage('a1').configurations)).toEqual([]);
            expect(depotStrict(dependentPackage('a2').configurations)).toEqual([]);
        });

        it('refuses the core menu below the menu of invoicing', () => {
            expect(depotStrict(dependentPackage('a1', 'withCoreIntoOwnFeature').configurations)).toEqual([
                `menu "depot" of the core of "depot" points at feature "invoicing" (${DEPOT_HIDS.invoicingMenu}) — ${CORE_NEVER_ON_OWN_FEATURE}`,
            ]);
        });

        it('refuses the core form placing the title of masterdata, which invoicing reaches through billing and tracking', () => {
            expect(depotStrict(dependentPackage('a1', 'withForeignReach').configurations)).toEqual([
                `form "shipmentForm" of the core of "depot" points at the core of "masterdata" (${HIDS.title}), which the core of "depot" does not require — `
                + `add {bundle: ${MASTERDATA}} to its requires`,
            ]);
            const invoicingReaches = dependentPackage('a1').configurations.map((document) => (document._hid === DEPOT_HIDS.invoicingForm
                ? { ...document, layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('left', HIDS.invoiceNo), slot('right', HIDS.title)] }] }
                : document));
            expect(depotStrict(invoicingReaches)).toEqual([]);
        });

        it('refuses a feature pointing at a feature of its bundle it does not require', () => {
            const whole = dependentPackage('a1').configurations.map((document) => (document._hid === DEPOT_HIDS.customsDeskMenu ? { ...document, parent: DEPOT_HIDS.invoicingMenu } : document));

            expect(depotStrict(whole)).toEqual([
                `menu "customsDesk" of feature "customsDesk" points at feature "invoicing" (${DEPOT_HIDS.invoicingMenu}), which feature "customsDesk" does not require — `
                + `add {bundle: ${DEPOT}, feature: ${INVOICING}} to its requires`,
            ]);
        });

        // The graph names the entry under the wrong bundle. The strict check follows the
        // feature to the bundle its yml names, so invoicing placing ledger's field gives no line.
        it('gives no second line for a feature that a requirement names under the wrong bundle', () => {
            const whole = withRequires(dependentPackage('a1').configurations, INVOICING, [{ bundle: SAFETY, feature: BILLING, label: 'Billing' }, { bundle: SAFETY, feature: LEDGER, label: 'Ledger' }]);

            expect(depotStrict(whole)).toEqual([]);
        });

        it('refuses the entity of ledger in a2 holding billing\'s field without requiring billing', () => {
            const whole = withRequires(dependentPackage('a2').configurations, LEDGER, []);

            expect(depotStrict(whole)).toEqual([
                `entity "ledgerEntry" of feature "ledger" points at feature "billing" (${HIDS.invoiceNo}), which feature "ledger" does not require — `
                + `add {bundle: ${SAFETY}, feature: ${BILLING}} to its requires`,
            ]);
        });
    });
});

describe('pointsOutside and needsTheInstance', () => {
    it('stays inside for a package that points only at itself and at system objects', () => {
        const inside = shippingPackage().filter((document) => document.bundle !== MASTERDATA);

        expect(pointsOutside(inside, SHIPPING_BUNDLE, isSystem)).toBe(false);
        expect(needsTheInstance(inside, SHIPPING_BUNDLE, isSystem)).toBe(false);
    });

    it('points outside with a dock into a bundle the package does not own', () => {
        expect(pointsOutside(shippingPackage(), SHIPPING_BUNDLE, isSystem)).toBe(true);
    });

    it('points outside with a reference to a hid that is neither the package\'s nor a system object', () => {
        const inside = shippingPackage().filter((document) => document.bundle !== MASTERDATA);
        const reaching = inside.map((document) => (document.type === 'form' ? { ...document, layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('left', HIDS.title)] }] } : document));

        expect(pointsOutside(reaching, SHIPPING_BUNDLE, isSystem)).toBe(true);
    });

    it('takes the bundle of the manifest for the package\'s own, also without its bundle yml, and a nested hid of the package for its own', () => {
        const withoutBundleYml = shippingPackage().filter((document) => document.bundle !== MASTERDATA && document.type !== 'bundle');
        const nested = [...withoutBundleYml, { _hid: CARRIERS_MENU, type: 'menu', bundle: SHIPPING_BUNDLE, name: 'carriers', action: { _hid: CARRIERS_ACTION }, also: CARRIERS_ACTION }];

        expect(pointsOutside(withoutBundleYml, SHIPPING_BUNDLE, isSystem)).toBe(false);
        expect(pointsOutside(nested, SHIPPING_BUNDLE, isSystem)).toBe(false);
    });

    it('takes the record of the app the package belongs to for its own', () => {
        const app = 'App.6b104b7309e1eb76f512d57e';
        const inside = shippingPackage().filter((document) => document.bundle !== MASTERDATA);
        const naming = [...inside, { _hid: CARRIERS_MENU, type: 'menu', bundle: SHIPPING_BUNDLE, name: 'carriers', source: { app } }];

        expect(pointsOutside(naming, SHIPPING_BUNDLE, isSystem)).toBe(true);
        expect(pointsOutside(naming, SHIPPING_BUNDLE, isSystem, app)).toBe(false);
        expect(needsTheInstance(naming, SHIPPING_BUNDLE, isSystem, app)).toBe(false);
    });

    it('needs the instance for a feature yml or a requires that is not empty, whatever the package points at', () => {
        const inside = shippingPackage().filter((document) => document.bundle !== MASTERDATA);
        const withRequiresOf = (requires: Array<Record<string, string>>): Array<DeliveredDocument> => inside.map((document) => (document.type === 'bundle' ? { ...document, requires } : document));

        expect(needsTheInstance(withRequiresOf([{ bundle: MASTERDATA }]), SHIPPING_BUNDLE, isSystem)).toBe(true);
        expect(needsTheInstance(withRequiresOf([]), SHIPPING_BUNDLE, isSystem)).toBe(false);
        expect(needsTheInstance([...inside, { _hid: LABELS_FEATURE, type: 'feature', bundle: SHIPPING_BUNDLE, name: 'labels' }], SHIPPING_BUNDLE, isSystem)).toBe(true);
        expect(needsTheInstance(dependentPackage('a1').configurations, DEPOT, isSystem)).toBe(true);
    });
});
