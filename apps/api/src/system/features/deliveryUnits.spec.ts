import { jest } from '@jest/globals';
import TestSetup from '../../../test/TestSetup.js';
import { fixtureHid } from '../../../test/configTree/configTree.js';
import {
    BILLING, CUSTOMS, FEATURE_APP, HIDS, MASTERDATA, SAFETY, SHIPPING_APP, SIDEBAR_LAYOUT, TRACKING,
    featurePackage, shippingPackage, stripFeatures, withoutOwnDocks,
} from '../../../test/delivery/featurePackage.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import type { ConfigurationListKind } from '../configTypes/configurationListMerge.js';
import fieldClasses from '../fields/fields/index.js';
import { fieldListsOf } from '../fields/fieldDeliveryRules.js';
import FieldService from '../fields/FieldService.js';
import SchemaService from '../schemas/SchemaService.js';
import {
    UnitNames, deliveryUnitsOf, isDockShaped, ownedBundlesOf, selectionEntriesOf, unitFeatureOf, unitKey, type DeliveredDocument, type IDeliveryUnitEntry, type ISelectedEntry,
} from './deliveryUnits.js';
import { liveKey, selectDelivery, type IDeliveryInstance } from './deliverySelection.js';

/**
 * @file Specs of the unit model of a delivered package (deliveryUnits.ts). Every document belongs
 * to one delivering unit: the core of a bundle or one feature of it. In a bundle the package owns,
 * a hid that occurs once is the owner, and a hid that occurs more than once has one whole document
 * (the owner) and dock-shaped documents (docks of their units into the owner's unit). A document in
 * a bundle the package does not own is a dock. The structural problems are found on the whole
 * package: among them one hid in two bundles (a stray copy, with the core's line), and an
 * entry of one object that one unit delivers and another replaces. The fixture is the versioned
 * feature package of the delivery specs (test/delivery). The documents a run delivers keep the entries
 * the whole package gives them (selectionEntriesOf), with their position in it as packageIndex.
 *
 * The last block is the guard of the shape rule: for every registered type with lists, a document
 * that carries only what a dock may carry fails its schema build. So a dock-shaped document can
 * never be a whole one.
 */

const v1 = (): Array<DeliveredDocument> => featurePackage('v1').configurations;

/** A second own bundle of a package, when it ships its bundle yml. */
const SECOND = 'Bundle.6b0ec621874b45fa1d8774fd';

/** An instance that holds the bundle of masterdata, which tracking requires, and nothing more. */
function masterdataOnly(): IDeliveryInstance {
    return { featureYmls: [], live: new Set([liveKey(MASTERDATA, undefined)]), documents: [], isSystem: () => false, appsOfBundle: () => [] };
}

/** The entry of the document with this hid and this unit feature (undefined for the core). */
function entryOf(configurations: ReadonlyArray<DeliveredDocument>, entries: ReadonlyArray<IDeliveryUnitEntry>, hid: string, feature?: string): IDeliveryUnitEntry {
    const index = configurations.findIndex((document) => document._hid === hid && (unitFeatureOf(document) ?? undefined) === feature && document.type !== 'feature');
    const entry = entries.find((candidate) => candidate.index === index);
    if (!entry) {
        throw new Error(`no entry for ${hid} of ${feature ?? 'the core'}`);
    }
    return entry;
}

/** A whole-package entry as selectionEntriesOf gives it: the position as packageIndex. */
function asSelected(entry: IDeliveryUnitEntry | undefined): ISelectedEntry | undefined {
    if (!entry) {
        return undefined;
    }
    const { index, ...rest } = entry;
    return { ...rest, packageIndex: index };
}

/** The entry of a document found by its position. */
function at(entries: ReadonlyArray<IDeliveryUnitEntry>, index: number): IDeliveryUnitEntry | undefined {
    return entries.find((entry) => entry.index === index);
}

/** The dock rule per bundle: a document of a bundle the app does not own is a dock. */
function isDockPerBundle(configurations: ReadonlyArray<DeliveredDocument>, ownBundle: string, configuration: DeliveredDocument): boolean {
    const owned = ownedBundlesOf(configurations, ownBundle);
    return configuration.type !== 'bundle' && Boolean(configuration.bundle) && !owned.has(String(configuration.bundle));
}

const core = { bundle: SAFETY };
const tracking = { bundle: SAFETY, feature: TRACKING };
const billing = { bundle: SAFETY, feature: BILLING };

/** A package without features shaped like the docks spec: an own field, docks into masterdata of several types. */
function docksSpecPackage(): Array<DeliveredDocument> {
    const price = fixtureHid('Field__string', 'noteField');
    const status = fixtureHid('Field__enumeration', 'foreignField');
    return [
        { _hid: price, type: 'field', bundle: SAFETY, fieldType: 'string', name: 'price', label: 'Price' },
        { _hid: HIDS.product, type: 'entity', bundle: MASTERDATA, name: 'product', fields: { price } },
        { _hid: HIDS.productForm, type: 'form', bundle: MASTERDATA, name: 'productForm', layouts: [{ layout: SIDEBAR_LAYOUT, slots: [{ slotId: 'top', element: { field: { fieldReference: price } } }] }] },
        { _hid: fixtureHid('View', 'neighbourView'), type: 'view', bundle: MASTERDATA, name: 'products', viewType: { table: { columns: [] } } },
        { _hid: status, type: 'field', bundle: MASTERDATA, fieldType: 'enumeration', name: 'lifecycle', items: { archived: { label: 'Archived' } } },
        { _hid: fixtureHid('Menu', 'neighbourMenu'), type: 'menu', bundle: MASTERDATA, name: 'prices', label: 'Prices' },
        // A document without a bundle is no dock: the groups report it.
        { _hid: fixtureHid('Menu', 'menu'), type: 'menu', name: 'loose', label: 'Loose' },
    ];
}

describe('unitFeatureOf', () => {
    it('reads no key, null and "" as the core', () => {
        expect(unitFeatureOf({ _hid: HIDS.ordersMenu, type: 'menu', bundle: SAFETY })).toBeUndefined();
        expect(unitFeatureOf({ _hid: HIDS.ordersMenu, type: 'menu', bundle: SAFETY, feature: null })).toBeUndefined();
        expect(unitFeatureOf({ _hid: HIDS.ordersMenu, type: 'menu', bundle: SAFETY, feature: '' })).toBeUndefined();
    });

    it('reads the feature a document names', () => {
        expect(unitFeatureOf({ _hid: HIDS.trackingMenu, type: 'menu', bundle: SAFETY, feature: TRACKING })).toBe(TRACKING);
    });

    it('gives a feature yml its own hid and a bundle yml no feature', () => {
        expect(unitFeatureOf({ _hid: BILLING, type: 'feature', bundle: SAFETY, name: 'billing' })).toBe(BILLING);
        expect(unitFeatureOf({ _hid: SAFETY, type: 'bundle', name: 'safety', feature: TRACKING })).toBeUndefined();
    });

    // The unit model reads the key only on a type that takes it as the marker of its unit.
    it('reads no feature from a type whose documents never carry the key, whatever its spelling', () => {
        expect(unitFeatureOf({ _hid: fixtureHid('List', 'list'), type: 'list', bundle: SAFETY, name: 'sizes', feature: TRACKING })).toBeUndefined();
        expect(unitFeatureOf({ _hid: SAFETY, type: 'Bundle', name: 'safety', feature: TRACKING })).toBeUndefined();
    });

    it('reads only the top level: the key of an inner block is the document\'s own', () => {
        expect(unitFeatureOf({ _hid: HIDS.trackingForm, type: 'form', bundle: SAFETY, layouts: [{ feature: TRACKING }], options: { feature: TRACKING } })).toBeUndefined();
    });
});

describe('deliveryUnitsOf — the cases of the model', () => {
    it('gives every document of v1 its unit, its role and the unit of its object', () => {
        const configurations = v1();
        const { entries } = deliveryUnitsOf(configurations, SAFETY);
        expect(entries).toHaveLength(configurations.length);
        // A bundle yml is the core of itself, a feature yml its own unit.
        expect(at(entries, 0)).toEqual({ index: 0, unit: core, role: 'owner', object: core });
        const trackingYml = configurations.findIndex((document) => document._hid === TRACKING);
        expect(at(entries, trackingYml)).toEqual({ index: trackingYml, unit: tracking, role: 'owner', object: tracking });
        // (1) a core owner.
        expect(entryOf(configurations, entries, HIDS.order)).toMatchObject({ unit: core, role: 'owner', object: core });
        // (2) a feature owner.
        expect(entryOf(configurations, entries, HIDS.trackingMenu, TRACKING)).toMatchObject({ unit: tracking, role: 'owner', object: tracking });
        // (3) a feature dock into the own core: the same hid as the core entity.
        expect(entryOf(configurations, entries, HIDS.order, TRACKING)).toMatchObject({ unit: tracking, role: 'dock', object: core });
        // (4) a feature dock into a foreign bundle: its key names the delivering feature.
        expect(entryOf(configurations, entries, HIDS.product, TRACKING)).toMatchObject({ unit: tracking, role: 'dock', object: 'foreign' });
        // (5) a feature translation belongs to its feature.
        expect(entryOf(configurations, entries, HIDS.trackingTranslation, TRACKING)).toMatchObject({ unit: tracking, role: 'owner', object: tracking });
        // (6) a feature dock into another feature: billing places into tracking's form.
        expect(entryOf(configurations, entries, HIDS.trackingForm, TRACKING)).toMatchObject({ unit: tracking, role: 'owner', object: tracking });
        expect(entryOf(configurations, entries, HIDS.trackingForm, BILLING)).toMatchObject({ unit: billing, role: 'dock', object: tracking });
    });

    it('finds the owner by its shape, not by its place: docks listed before their owners give the entries of v1', () => {
        // A folder walk lists features/ before forms/: tracking's dock into the core entity and
        // billing's dock into tracking's form come first here.
        const configurations = v1();
        const isDockFirst = (document: DeliveredDocument): boolean => (document._hid === HIDS.order && document.feature === TRACKING)
            || (document._hid === HIDS.trackingForm && document.feature === BILLING);
        const order = [
            ...configurations.map((_document, index) => index).filter((index) => isDockFirst(configurations[index])),
            ...configurations.map((_document, index) => index).filter((index) => !isDockFirst(configurations[index])),
        ];
        expect(order.slice(0, 2).map((index) => String(configurations[index].feature))).toEqual([TRACKING, BILLING]);
        const reordered = order.map((index) => configurations[index]);
        const before = deliveryUnitsOf(configurations, SAFETY).entries;
        const { entries, problems } = deliveryUnitsOf(reordered, SAFETY);
        expect(problems).toEqual([]);
        expect(entries).toEqual(order.map((original, index) => ({ ...at(before, original), index })));
        expect(entryOf(reordered, entries, HIDS.order)).toMatchObject({ unit: core, role: 'owner', object: core });
        expect(entryOf(reordered, entries, HIDS.trackingForm, BILLING)).toMatchObject({ unit: billing, role: 'dock', object: tracking });
    });

    it('gives a core dock into a foreign bundle the core of the manifest bundle', () => {
        const configurations = shippingPackage();
        const { entries, problems } = deliveryUnitsOf(configurations, SHIPPING_APP.bundle);
        expect(problems).toEqual([]);
        expect(at(entries, 0)).toEqual({ index: 0, unit: { bundle: SHIPPING_APP.bundle }, role: 'dock', object: 'foreign' });
        expect(at(entries, 1)).toEqual({ index: 1, unit: { bundle: SHIPPING_APP.bundle }, role: 'dock', object: 'foreign' });
    });

    it('finds no structural problem in v1, v2 and v3, and gives every document an entry', () => {
        for (const version of ['v1', 'v2', 'v3'] as const) {
            const { configurations } = featurePackage(version);
            const { entries, problems } = deliveryUnitsOf(configurations, SAFETY);
            expect({ version, problems, entries: entries.map((entry) => entry.index) })
                .toEqual({ version, problems: [], entries: configurations.map((_document, index) => index) });
        }
    });

    it('(7) refuses a core dock into an own feature, naming the core and the feature', () => {
        const configurations = [
            ...v1(),
            { _hid: HIDS.trackingForm, type: 'form', bundle: SAFETY, name: 'trackingForm', layouts: [{ layout: SIDEBAR_LAYOUT, slots: [{ slotId: 'bottom', element: { field: { fieldReference: HIDS.note } } }] }] },
        ];
        const { entries, problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(at(entries, configurations.length - 1)).toMatchObject({ unit: core, role: 'dock', object: tracking });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('form "trackingForm"');
        expect(problems[0]).toContain('the core of "safety"');
        expect(problems[0]).toContain('feature "tracking"');
        expect(problems[0]).toContain('the core never builds on a feature of its bundle');
    });

    it('keeps a hid that occurs once the owner in the unit it names (the unit move)', () => {
        // v3: tracking's menu without the key is a core owner.
        const v3 = featurePackage('v3').configurations;
        expect(entryOf(v3, deliveryUnitsOf(v3, SAFETY).entries, HIDS.trackingMenu)).toMatchObject({ unit: core, role: 'owner', object: core });
        // The core entity order moved into tracking: once in the package, so the owner in tracking.
        const moved = v1()
            .filter((document) => !(document._hid === HIDS.order && document.feature === TRACKING))
            .map((document) => document._hid === HIDS.order ? { ...document, feature: TRACKING } : document);
        const { entries, problems } = deliveryUnitsOf(moved, SAFETY);
        expect(problems).toEqual([]);
        expect(entryOf(moved, entries, HIDS.order, TRACKING)).toMatchObject({ unit: tracking, role: 'owner', object: tracking });
    });

    it('splits a package without features into owners and docks exactly as the per-bundle rule', () => {
        const packages: Array<{ name: string; configurations: Array<DeliveredDocument>; ownBundle: string }> = [
            { name: 'safety without features', configurations: withoutOwnDocks(stripFeatures(v1()), SAFETY), ownBundle: SAFETY },
            { name: 'safety v2 without features', configurations: withoutOwnDocks(stripFeatures(featurePackage('v2').configurations), SAFETY), ownBundle: SAFETY },
            { name: 'shipping', configurations: shippingPackage(), ownBundle: SHIPPING_APP.bundle },
            { name: 'the docks spec shape', configurations: docksSpecPackage(), ownBundle: SAFETY },
        ];
        for (const { name, configurations, ownBundle } of packages) {
            const { entries, problems } = deliveryUnitsOf(configurations, ownBundle);
            expect({ name, problems }).toEqual({ name, problems: [] });
            const roles = configurations.map((configuration, index) => `${index} ${String(configuration._hid)} ${at(entries, index)?.role}`);
            const perBundle = configurations.map((configuration, index) => `${index} ${String(configuration._hid)} ${isDockPerBundle(configurations, ownBundle, configuration) ? 'dock' : 'owner'}`);
            expect({ name, roles }).toEqual({ name, roles: perBundle });
            // Without features every unit is a core.
            expect(entries.every((entry) => entry.unit.feature === undefined)).toBe(true);
        }
    });
});

describe('selectionEntriesOf — the entries of the documents a run delivers', () => {
    it('gives the selected documents the entries the whole package gives them, in the order of the selection', () => {
        const whole = v1();
        const wholeEntries = deliveryUnitsOf(whole, SAFETY).entries;
        // A run of the core and billing, as a reapply leaves it when tracking is only already there.
        const selected = whole.filter((document) => unitFeatureOf(document) !== TRACKING);
        const entries = selectionEntriesOf(selected, SAFETY, whole);
        expect(entries).toEqual(selected.map((document) => asSelected(at(wholeEntries, whole.indexOf(document)))));
        // Billing's placement into tracking's form stays a dock into tracking, though tracking's form is not selected.
        const placement = selected.findIndex((document) => document._hid === HIDS.trackingForm);
        expect(entries[placement]).toMatchObject({ unit: billing, role: 'dock', object: tracking });
        // Asked of the selection alone, the placement is the only document of its hid, so its owner.
        expect(at(deliveryUnitsOf(selected, SAFETY).entries, placement)).toMatchObject({ unit: billing, role: 'owner' });
    });

    it('finds a document that is a new object, such as a merged translation, by its hid in its unit', () => {
        const whole = v1();
        const merged = { _hid: HIDS.coreTranslation, type: 'translation', bundle: SAFETY, language: 'de', strings: { Orders: 'Aufträge', Billing: 'Abrechnung' } };
        const selected = [...whole.filter((document) => document.type !== 'translation'), merged];
        const entries = selectionEntriesOf(selected, SAFETY, whole);
        const coreTranslation = whole.findIndex((document) => document._hid === HIDS.coreTranslation);
        expect(entries[selected.length - 1]).toEqual(asSelected(at(deliveryUnitsOf(whole, SAFETY).entries, coreTranslation)));
    });

    // A merged translation that only features delivered is no document of the package as it is.
    it('gives a merged translation of features only the core and no position in the whole package', () => {
        const whole = v1().filter((document) => document._hid !== HIDS.coreTranslation);
        const plan = selectDelivery({ configurations: whole, ownBundle: SAFETY, run: 'install', chosen: [TRACKING, BILLING], instance: masterdataOnly() });
        const merged = plan.configurations.findIndex((document) => document.type === 'translation');
        expect(plan.configurations[merged].feature).toBeUndefined();
        expect(selectionEntriesOf(plan.configurations, SAFETY, whole)[merged]).toEqual({ unit: core, role: 'owner', object: core });
    });

    it('takes a copy of a document in its own unit for an owner (the validation names it delivered twice)', () => {
        const copy = { _hid: HIDS.order, type: 'entity', bundle: SAFETY, name: 'order', fields: { extra: HIDS.note } };
        const configurations = [...v1(), copy];
        expect(at(deliveryUnitsOf(configurations, SAFETY).entries, configurations.length - 1)).toMatchObject({ role: 'dock', object: core });
        expect(selectionEntriesOf(configurations, SAFETY)[configurations.length - 1]).toEqual({ packageIndex: configurations.length - 1, unit: core, role: 'owner', object: core });
    });

    it('gives the whole package its own entries by position when no other package is named', () => {
        const configurations = v1();
        expect(selectionEntriesOf(configurations, SAFETY)).toEqual(deliveryUnitsOf(configurations, SAFETY).entries.map(asSelected));
    });
});

describe('deliveryUnitsOf — structural problems of the whole package', () => {
    it('refuses two whole documents of one hid in two units, naming both', () => {
        // billing delivers tracking's form whole instead of docking into it.
        const configurations = v1().map((document) => document._hid === HIDS.trackingForm && document.feature === BILLING
            ? { ...document, label: 'Billing form', entity: HIDS.order }
            : document);
        const { problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^form "trackingForm" is delivered whole by feature "tracking" and by feature "billing"/);
    });

    it('refuses the same hid twice in one unit, in an own and in a foreign bundle', () => {
        const trackingDocks = v1().filter((document) => document.feature === TRACKING && (document._hid === HIDS.order || document._hid === HIDS.product));
        const configurations = [...v1(), ...trackingDocks.map((document) => ({ ...document }))];
        const { problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(problems).toHaveLength(2);
        expect(problems[0]).toMatch(/^entity "order" is delivered twice by feature "tracking" \(Entity\./);
        expect(problems[1]).toMatch(/^entity "product" is delivered twice by feature "tracking" \(Entity\./);
    });

    it('refuses a dock into an object of its own unit as delivered twice, in the core with a line that names no unit', () => {
        const configurations = [...v1(), { _hid: HIDS.order, type: 'entity', bundle: SAFETY, name: 'order', fields: { extra: HIDS.note } }];
        const { problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(problems).toEqual([`entity "order" is delivered twice (${HIDS.order}) — one of its files is a stray copy`]);
    });

    it('names a document delivered twice in a package without features with a line that names no unit, also with a forged hid', () => {
        // A core never names its unit in the line.
        const prices = { _hid: HIDS.ordersMenu, type: 'menu', bundle: SAFETY, name: 'prices', label: 'Prices' };
        expect(deliveryUnitsOf([v1()[0], prices, { ...prices }], SAFETY).problems).toEqual([
            `menu "prices" is delivered twice (${HIDS.ordersMenu}) — one of its files is a stray copy`,
        ]);
        const forged = `${HIDS.ordersMenu}x\n- menu "forged": all good`;
        const twice = { _hid: forged, type: 'menu', bundle: SAFETY, label: 'Prices' };
        const escapedHid = JSON.stringify(forged).slice(1, -1);
        expect(deliveryUnitsOf([v1()[0], twice, { ...twice }], SAFETY).problems).toEqual([
            `menu ${JSON.stringify(forged)} is delivered twice (${escapedHid}) — one of its files is a stray copy`,
        ]);
        // A foreign dock of the core delivered twice, too.
        const product = { _hid: HIDS.product, type: 'entity', bundle: MASTERDATA, name: 'product', fields: { note: HIDS.note } };
        expect(deliveryUnitsOf([v1()[0], product, { ...product }], SAFETY).problems).toEqual([
            `entity "product" is delivered twice (${HIDS.product}) — one of its files is a stray copy`,
        ]);
    });

    it('names copies of one object in one unit only as delivered twice, also dock-shaped ones and ones with another key', () => {
        // A field with identity and field type only is dock-shaped: its copy is a stray copy, no
        // object without its owner.
        const note = { _hid: HIDS.note, type: 'field', bundle: SAFETY, name: 'note', fieldType: 'string' };
        expect(deliveryUnitsOf([v1()[0], note, { ...note }], SAFETY).problems).toEqual([
            `field "note" is delivered twice (${HIDS.note}) — one of its files is a stray copy`,
        ]);
        // Two docks of the core into one foreign entity that map one key to two fields.
        const product = { _hid: HIDS.product, type: 'entity', bundle: MASTERDATA, name: 'product', fields: { note: HIDS.note } };
        expect(deliveryUnitsOf([v1()[0], product, { ...product, fields: { note: HIDS.trackingCode } }], SAFETY).problems).toEqual([
            `entity "product" is delivered twice (${HIDS.product}) — one of its files is a stray copy`,
        ]);
    });

    it('refuses a dock that names its object by another name than its owner in the package, naming both units', () => {
        const configurations = v1().map((document) => document._hid === HIDS.trackingForm && document.feature === BILLING ? { ...document, name: 'billingForm' } : document);
        const { problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^form "billingForm" of feature "billing": .* is form "trackingForm" of bundle .* in feature "tracking", not what the dock names/);
    });

    it('refuses one entity key that maps to two fields across the owner and a dock, naming both units', () => {
        // tracking docks its field under the key the core uses for note.
        const configurations = v1().map((document) => document._hid === HIDS.order && document.feature === TRACKING ? { ...document, fields: { note: HIDS.trackingCode } } : document);
        const { problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^entity "order": key "note" holds .* in the core of "safety" and .* in feature "tracking" — one key holds one field/);
    });

    it('refuses one entity key that maps to two fields across the docks of two units into a foreign entity', () => {
        const configurations = [
            ...v1(),
            { _hid: HIDS.product, type: 'entity', bundle: MASTERDATA, feature: BILLING, name: 'product', fields: { trackingCode: HIDS.invoiceNo } },
        ];
        const { problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^entity "product": key "trackingCode" holds .* in feature "tracking" and .* in feature "billing"/);
    });

    it('refuses dock-shaped documents of one own hid without a whole document, naming their units', () => {
        const configurations = [
            ...v1().filter((document) => !(document._hid === HIDS.order && document.feature === undefined)),
            { _hid: HIDS.order, type: 'entity', bundle: SAFETY, feature: BILLING, name: 'order', fields: { invoiceNo: HIDS.invoiceNo } },
        ];
        const { problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^entity "order" is docked into by feature "tracking" and feature "billing" \(Entity\..*\), but no unit delivers it whole/);
    });

    describe('one hid in two bundles is a stray copy, named with the core\'s line', () => {
        const ORDERS = HIDS.ordersMenu;
        const second = { _hid: SECOND, type: 'bundle', name: 'second', label: 'Second' };
        const orders = (bundle: string): DeliveredDocument => ({ _hid: ORDERS, type: 'menu', bundle, name: 'orders', label: 'Orders' });
        const twice = `menu "orders" is delivered twice (${ORDERS}) — one of its files is a stray copy`;

        it('names a menu in two own bundles of a package without features once, and keeps both owners', () => {
            const configurations = [v1()[0], second, orders(SAFETY), orders(SECOND)];
            const { entries, problems } = deliveryUnitsOf(configurations, SAFETY);
            expect(problems).toEqual([twice]);
            expect(entries.map((entry) => entry.role)).toEqual(['owner', 'owner', 'owner', 'owner']);
        });

        it('names an own copy and a foreign copy of one hid once, and keeps the per-bundle roles', () => {
            const configurations = [v1()[0], second, orders(SECOND), orders(MASTERDATA)];
            const { entries, problems } = deliveryUnitsOf(configurations, SAFETY);
            expect(problems).toEqual([twice]);
            expect(entries.map((entry) => entry.role)).toEqual(['owner', 'owner', 'owner', 'dock']);
        });

        // A dock-shaped copy in another own bundle is no dock into the owner: one hid lies in one bundle.
        it('names a dock-shaped copy of a form in another own bundle as delivered twice, and nothing else', () => {
            const form = v1().find((document) => document._hid === HIDS.trackingForm && document.feature === TRACKING) as DeliveredDocument;
            const { feature: _feature, ...whole } = form;
            const copy = { _hid: HIDS.trackingForm, type: 'form', bundle: SECOND, name: 'trackingForm', layouts: [{ layout: SIDEBAR_LAYOUT, slots: [] }] };
            const { problems } = deliveryUnitsOf([v1()[0], second, whole, copy], SAFETY);
            expect(problems).toEqual([`form "trackingForm" is delivered twice (${HIDS.trackingForm}) — one of its files is a stray copy`]);
        });

        it('refuses a foreign document of a feature that reuses the hid of a core owner, also while the feature is off', () => {
            const configurations = [
                ...v1(),
                { _hid: HIDS.order, type: 'entity', bundle: MASTERDATA, feature: BILLING, name: 'order', fields: { invoiceNo: HIDS.invoiceNo } },
            ];
            const line = `entity "order" is delivered twice (${HIDS.order}) — one of its files is a stray copy`;
            expect(deliveryUnitsOf(configurations, SAFETY).problems).toEqual([line]);
            const plan = selectDelivery({ configurations, ownBundle: SAFETY, run: 'install', chosen: [TRACKING], instance: masterdataOnly() });
            expect(plan.problems).toEqual([line]);
        });
    });

    describe('entries of one object from two units: each unit adds entries of its own', () => {
        const STATUS = 'Field__enumeration.6b0ec621e3b181b81cc24d62';
        const FORM = 'Form.6b0ec6221b68a4f255a69751';
        const ITEM = 'Item.6b0ec6221f5f4e61e7700558';
        const status = (feature: string | undefined, items: Record<string, unknown>, more: Record<string, unknown> = {}): DeliveredDocument => ({
            _hid: STATUS, type: 'field', bundle: SAFETY, ...feature === undefined ? {} : { feature }, name: 'status', ...more, items,
        });
        const orderForm = (feature: string | undefined, slots: Array<Record<string, unknown>>, more: Record<string, unknown> = {}): DeliveredDocument => ({
            _hid: FORM, type: 'form', bundle: SAFETY, ...feature === undefined ? {} : { feature }, name: 'orderForm', ...more, layouts: [{ layout: SIDEBAR_LAYOUT, slots }],
        });
        const coreForm = (slots: Array<Record<string, unknown>>): DeliveredDocument => orderForm(undefined, slots, { label: 'Order', entity: HIDS.order });
        const place = (slotId: string, field: string, id?: string): Record<string, unknown> => ({ ...id === undefined ? {} : { _hid: id }, slotId, element: { field: { fieldReference: field } } });

        it('refuses one item of an enumeration with two values from two features, naming both', () => {
            const configurations = [
                ...v1(),
                status(undefined, { open: { label: 'Open' } }, { fieldType: 'enumeration', label: 'Status' }),
                status(TRACKING, { shipped: { label: 'Shipped' } }),
                status(BILLING, { shipped: { label: 'Invoiced' } }),
            ];
            expect(deliveryUnitsOf(configurations, SAFETY).problems).toEqual([
                `field "status": feature "tracking" adds an entry of items that feature "billing" replaces (${STATUS}) — each unit adds entries of its own`,
            ]);
        });

        it('refuses one item with two values from two features into a foreign enumeration that names no field type', () => {
            const foreign = (feature: string, label: string): DeliveredDocument => ({ _hid: STATUS, type: 'field', bundle: MASTERDATA, feature, name: 'status', items: { shipped: { label } } });
            const configurations = [...v1(), foreign(TRACKING, 'Shipped'), foreign(BILLING, 'Invoiced')];
            expect(deliveryUnitsOf(configurations, SAFETY).problems).toEqual([
                `field "status": feature "tracking" adds an entry of items that feature "billing" replaces (${STATUS}) — each unit adds entries of its own`,
            ]);
        });

        it('refuses one stable placement id placed by two features', () => {
            const configurations = [...v1(), coreForm([place('top', HIDS.note)]), orderForm(TRACKING, [place('left', HIDS.trackingCode, ITEM)]), orderForm(BILLING, [place('right', HIDS.invoiceNo, ITEM)])];
            expect(deliveryUnitsOf(configurations, SAFETY).problems).toEqual([
                `form "orderForm": feature "tracking" adds an entry of layouts that feature "billing" replaces (${FORM}) — each unit adds entries of its own`,
            ]);
        });

        it('refuses one field placed by two features without ids: the merge takes them for one placement', () => {
            const configurations = [...v1(), coreForm([place('top', HIDS.trackingCode)]), orderForm(TRACKING, [place('left', HIDS.note)]), orderForm(BILLING, [place('right', HIDS.note)])];
            expect(deliveryUnitsOf(configurations, SAFETY).problems).toEqual([
                `form "orderForm": feature "tracking" adds an entry of layouts that feature "billing" replaces (${FORM}) — each unit adds entries of its own`,
            ]);
        });

        it('refuses a feature dock that takes the placement id of its owner', () => {
            const configurations = [...v1(), coreForm([place('top', HIDS.note, ITEM)]), orderForm(TRACKING, [place('left', HIDS.trackingCode, ITEM)])];
            expect(deliveryUnitsOf(configurations, SAFETY).problems).toEqual([
                `form "orderForm": the core of "safety" adds an entry of layouts that feature "tracking" replaces (${FORM}) — each unit adds entries of its own`,
            ]);
        });

        it('lets two units deliver equal entries, and entries of their own into one object', () => {
            const configurations = [
                ...v1(),
                status(undefined, { open: { label: 'Open' } }, { fieldType: 'enumeration', label: 'Status' }),
                status(TRACKING, { shipped: { label: 'Shipped' } }),
                status(BILLING, { shipped: { label: 'Shipped' }, billed: { label: 'Billed' } }),
                coreForm([place('top', HIDS.note)]),
                orderForm(TRACKING, [place('left', HIDS.trackingCode)]),
                orderForm(BILLING, [place('right', HIDS.invoiceNo)]),
            ];
            expect(deliveryUnitsOf(configurations, SAFETY).problems).toEqual([]);
        });
    });

    it('refuses a document that names a feature the package does not deliver, or one of another bundle', () => {
        const configurations = [
            ...v1(),
            // customs is no feature of v1.
            { _hid: HIDS.customsMenu, type: 'menu', bundle: SAFETY, feature: CUSTOMS, name: 'customs', label: 'Customs' },
            // With its bundle yml masterdata is an own bundle: tracking's dock into product names a
            // feature of safety, not of masterdata.
            { _hid: MASTERDATA, type: 'bundle', name: 'masterdata', label: 'Masterdata' },
        ];
        const { problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(problems).toEqual([
            expect.stringMatching(/^entity "product": feature "tracking" belongs to bundle "safety", not to "masterdata"/),
            expect.stringMatching(/^menu "customs": feature Feature\.\w+ is no feature this package delivers/),
        ]);
    });

    // The unit model checks the value of the key, so its line says what is wrong with the value.
    it('names a value that is no feature hid in the words of the writers, and a foreign dock in the words of a dock', () => {
        const menu = { _hid: HIDS.customsMenu, type: 'menu', bundle: SAFETY, feature: 'tracking', name: 'customs', label: 'Customs' };
        const dock = { _hid: fixtureHid('Entity', 'list'), type: 'entity', bundle: MASTERDATA, feature: CUSTOMS, name: 'supplier', fields: { trackingCode: HIDS.trackingCode } };
        expect(deliveryUnitsOf([...v1(), menu, dock], SAFETY).problems).toEqual([
            'menu "customs": feature "tracking" is not the hid of a feature: it holds "Feature." and 24 lower-case hex digits, or null for a document of the core of its bundle',
            `entity "supplier": feature ${CUSTOMS} is no feature this app delivers — a dock names the feature of its own app it belongs to`,
        ]);
    });

    it('refuses a feature yml in a bundle the package does not own', () => {
        const configurations = [...v1(), { _hid: CUSTOMS, type: 'feature', bundle: MASTERDATA, name: 'customs', label: 'Customs' }];
        const { entries, problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(at(entries, configurations.length - 1)).toMatchObject({ role: 'dock', object: 'foreign' });
        expect(problems).toEqual([expect.stringMatching(/^feature "customs": a feature belongs to a bundle of the app/)]);
    });

    // validateAppConfigurations names the shape problems and says the others in its own words.
    it('gives the problems about hids apart, without the lines about the feature a document names', () => {
        const stray = v1().find((document) => document._hid === HIDS.trackingMenu);
        const configurations = [
            ...v1(),
            { _hid: HIDS.customsMenu, type: 'menu', bundle: SAFETY, feature: CUSTOMS, name: 'customs', label: 'Customs' },
            { ...stray },
        ];
        const { problems, hidProblems } = deliveryUnitsOf(configurations, SAFETY);
        const twice = `menu "tracking" is delivered twice by feature "tracking" (${HIDS.trackingMenu}) — one of its files is a stray copy`;
        expect(problems).toEqual([expect.stringMatching(/^menu "customs": feature Feature\.\w+ is no feature this package delivers/), twice]);
        expect(hidProblems).toEqual([twice]);
    });

    it('leaves two translations of one unit and one language as they are, and one per unit passes', () => {
        const second = { _hid: HIDS.customsTranslation, type: 'translation', bundle: SAFETY, feature: TRACKING, language: 'de', strings: { More: 'Mehr' } };
        const configurations = [...v1(), second];
        const { entries, problems } = deliveryUnitsOf(configurations, SAFETY);
        expect(problems).toEqual([]);
        expect(at(entries, configurations.length - 1)).toMatchObject({ unit: tracking, role: 'owner', object: tracking });
    });
});

describe('UnitNames and unitKey — how a line names a unit', () => {
    /** The masterdata bundle of the tree, and a feature of it the package does not know. */
    const tree: ReadonlyArray<Record<string, unknown>> = [
        { _hid: MASTERDATA, type: 'bundle', name: 'masterdata', label: 'Masterdata' },
        { _hid: CUSTOMS, type: 'feature', bundle: MASTERDATA, name: 'catalog', label: 'Catalog' },
        { _hid: SAFETY, type: 'bundle', name: 'oldSafety', label: 'Old' },
    ];

    it('names the units of the package by their names, and any other by its hid', () => {
        const names = new UnitNames(v1());
        expect(names.unit(core)).toBe('the core of "safety"');
        expect(names.unit(billing)).toBe('feature "billing"');
        expect(names.unit({ bundle: MASTERDATA })).toBe(`the core of "${MASTERDATA}"`);
    });

    it('names a bundle and a feature of the tree or of another package, after those of the package', () => {
        const names = new UnitNames(v1(), tree);
        expect(names.bundle(MASTERDATA)).toBe('"masterdata"');
        expect(names.feature(CUSTOMS)).toBe('"catalog"');
        // The package comes first: its bundle keeps its own name.
        expect(names.unit(core)).toBe('the core of "safety"');
    });

    it('keys a unit by its bundle and its feature', () => {
        expect(unitKey(core)).toBe(`${SAFETY}|`);
        expect(unitKey(tracking)).toBe(`${SAFETY}|${TRACKING}`);
    });
});

describe('the shape rule: what a dock may carry', () => {
    it('calls a document with identity, feature and lists only dock-shaped, and one with any other key whole', () => {
        const dock = v1().find((document) => document._hid === HIDS.trackingForm && document.feature === BILLING) as DeliveredDocument;
        expect(isDockShaped(dock)).toBe(true);
        expect(isDockShaped({ ...dock, label: 'x' })).toBe(false);
        // An entity docks fields, a field keeps its field type, an enumeration adds items.
        expect(isDockShaped({ _hid: HIDS.order, type: 'entity', bundle: SAFETY, feature: TRACKING, name: 'order', fields: {}, search: {} })).toBe(true);
        expect(isDockShaped({ _hid: HIDS.note, type: 'field', bundle: SAFETY, name: 'status', fieldType: 'enumeration', items: {} })).toBe(true);
        expect(isDockShaped({ _hid: HIDS.note, type: 'field', bundle: SAFETY, name: 'status', items: {} }, 'enumeration')).toBe(true);
        expect(isDockShaped({ _hid: HIDS.note, type: 'field', bundle: SAFETY, name: 'note', fieldType: 'string', items: {} })).toBe(false);
        // A bundle yml and a feature yml are never docks.
        expect(isDockShaped({ _hid: SAFETY, type: 'bundle', name: 'safety' })).toBe(false);
        expect(isDockShaped({ _hid: TRACKING, type: 'feature', bundle: SAFETY, name: 'tracking' })).toBe(false);
    });
});

/** An empty list of a kind, so a document carries every list its type has. */
function emptyListOf(kind: ConfigurationListKind): unknown {
    return kind === 'slotList' || kind === 'refList' ? [] : {};
}

/** A document of a type that carries only what a dock may carry: identity, feature and every list (empty). */
function dockShapedDocument(prefix: string, type: string, lists: Readonly<Record<string, ConfigurationListKind>>, extra: Record<string, unknown> = {}): Record<string, unknown> {
    const document: Record<string, unknown> = { _hid: fixtureHid(prefix, 'anyDoc'), type, bundle: SAFETY, feature: TRACKING, name: 'docked', ...extra };
    for (const [key, kind] of Object.entries(lists)) {
        document[key] = emptyListOf(kind);
    }
    return document;
}

describe('guard: a dock-shaped document of every registered type with lists fails its schema build', () => {
    const test = new TestSetup();
    let restoreLog: () => void = () => undefined;

    beforeAll(async () => {
        await test.beforeAll();
        const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => spy.mockRestore();
    });
    beforeEach(async () => {
        await test.beforeEach();
    });
    afterEach(async () => {
        await test.afterEach();
    });
    afterAll(async () => {
        restoreLog();
        await test.afterAll();
    });

    /** Every registered type with lists, and every field type with lists: what the guard covers. */
    function guarded(): Array<{ name: string; document: Record<string, unknown>; build: () => void }> {
        const registry = ConfigTypeRegistry.getInstance();
        const rows: Array<{ name: string; document: Record<string, unknown>; build: () => void }> = [];
        for (const descriptor of registry.list()) {
            const lists = registry.configurationListsOf(descriptor.type);
            if (Object.keys(lists).length === 0) {
                continue;
            }
            // An entity docks fields besides its lists.
            const document = dockShapedDocument(descriptor.prefix, descriptor.type, lists, descriptor.type === 'entity' ? { fields: {} } : {});
            rows.push({
                name: descriptor.type,
                document,
                build: () => {
                    const schema = SchemaService.getInstance().getSchemaGeneric(descriptor.type);
                    if (!schema) {
                        throw new Error(`no schema for ${descriptor.type}`);
                    }
                    schema.build(document);
                },
            });
        }
        for (const fieldClass of fieldClasses) {
            const lists = fieldListsOf(fieldClass.fieldType);
            if (Object.keys(lists).length === 0) {
                continue;
            }
            const document = dockShapedDocument(`Field__${fieldClass.fieldType}`, 'field', lists, { fieldType: fieldClass.fieldType });
            rows.push({ name: `field ${fieldClass.fieldType}`, document, build: () => FieldService.getInstance().getFieldSchemaByName(fieldClass.fieldType).build(document) });
        }
        return rows;
    }

    it('covers the types with lists the registry holds', () => {
        expect(guarded().map((row) => row.name).sort()).toEqual(expect.arrayContaining(['dashboard', 'display', 'entity', 'field enumeration', 'form', 'timeline', 'view']));
    });

    it('every such document is dock-shaped, and its build fails for the missing label', () => {
        const results = guarded().map(({ name, document, build }) => {
            let failure = 'builds';
            try {
                build();
            } catch (e) {
                failure = /label/i.test(e instanceof Error ? e.message : String(e)) ? 'fails: label' : `fails otherwise: ${String(e)}`;
            }
            return `${name}: ${isDockShaped(document) ? 'dock-shaped' : 'whole'}, ${failure}`;
        });
        expect(results).toEqual(results.map((result) => `${result.split(':')[0]}: dock-shaped, fails: label`));
    });
});
