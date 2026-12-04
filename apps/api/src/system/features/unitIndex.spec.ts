import * as yaml from 'js-yaml';
import { DEPOT, DEPOT_APP_HID, DEPOT_HIDS, LEDGER, MASTERDATA_FEATURE, MASTERDATA_FEATURE_FIELD, dependentPackage, masterdataFeatureSeed } from '../../../test/delivery/dependentPackage.js';
import { BILLING, HIDS, MASTERDATA, SAFETY, SIDEBAR_LAYOUT, TRACKING, featurePackage, masterdataSeed, withoutOwnDocks } from '../../../test/delivery/featurePackage.js';
import type { DeliveredDocument } from './deliveryUnits.js';
import { unitIndexOf, type IUnitIndex } from './unitIndex.js';

/**
 * @file Specs of the index hid → unit (unitIndex.ts). The owners of the package of the run answer
 * first, then those of the packages of other apps the run switches on, then the live documents of
 * the tree. A dock never says which unit an object belongs to, and neither does a translation. A
 * system object, or a document of a system bundle, is 'system', and the test of it is asked once per
 * hid. A hid nobody knows has no unit.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
/** A field of the system bundle as a tree holds it (hid from `herp-cli hid`). */
const SYSTEM_FIELD = 'Field__string.6b0fee967d79bfeacc443794';
/** A menu of masterdata that lies marked deleted, and a hid nobody holds (both from `herp-cli hid`). */
const DELETED_MENU = 'Menu.6b0fefdce02a4211da531531';
const NOBODYS = 'Menu.6b0fee9606dee1c5e1e559d1';

/** The system objects as the core knows them here: the system bundle and the sidebar layout. */
const SYSTEM_HIDS: ReadonlySet<string> = new Set([SYSTEM_BUNDLE, SIDEBAR_LAYOUT]);

/** Whether a hid is a system object. */
function isSystem(hid: string): boolean {
    return SYSTEM_HIDS.has(hid);
}

/** A tree as files hold it, parsed. */
function parsed(files: Readonly<Record<string, string>>): Array<DeliveredDocument> {
    return Object.values(files).map((content) => yaml.load(content) as DeliveredDocument);
}

/**
 * The tree after an install of safety v1 with all its features, next to masterdata. A tree holds
 * each object once, with the docks merged in: the docks of the package are no documents of it.
 */
function v1Tree(): Array<DeliveredDocument> {
    const owners = withoutOwnDocks(featurePackage('v1').configurations, SAFETY).filter((document) => document.bundle !== MASTERDATA);
    return [...parsed(masterdataSeed()), ...owners];
}

/** The index of a run of safety with a version of its package on a tree. */
function safetyIndex(configurations: ReadonlyArray<DeliveredDocument>, documents: ReadonlyArray<DeliveredDocument> = v1Tree()): IUnitIndex {
    return unitIndexOf({ packages: [{ configurations, ownBundle: SAFETY }], documents, isSystem });
}

describe('unitIndexOf', () => {
    it('takes the unit from the package over the tree: v3 moves the menu of tracking to the core', () => {
        const index = safetyIndex(featurePackage('v3').configurations);

        expect(index.unitOf(HIDS.trackingMenu)).toEqual({ bundle: SAFETY });
        expect(safetyIndex(featurePackage('v1').configurations).unitOf(HIDS.trackingMenu)).toEqual({ bundle: SAFETY, feature: TRACKING });
    });

    it('names a bundle yml its core and a feature yml itself', () => {
        const index = safetyIndex(featurePackage('v1').configurations);

        expect(index.unitOf(SAFETY)).toEqual({ bundle: SAFETY });
        expect(index.unitOf(TRACKING)).toEqual({ bundle: SAFETY, feature: TRACKING });
        expect(index.unitOf(HIDS.invoiceNo)).toEqual({ bundle: SAFETY, feature: BILLING });
        expect(index.unitOf(MASTERDATA)).toEqual({ bundle: MASTERDATA });
    });

    it('never takes the unit of an object from a dock into it', () => {
        // billing docks into the form of tracking, tracking docks into the product of masterdata.
        const index = safetyIndex(featurePackage('v1').configurations);

        expect(index.unitOf(HIDS.trackingForm)).toEqual({ bundle: SAFETY, feature: TRACKING });
        expect(index.unitOf(HIDS.order)).toEqual({ bundle: SAFETY });
        expect(index.unitOf(HIDS.product)).toEqual({ bundle: MASTERDATA });
        expect(safetyIndex(featurePackage('v1').configurations, []).unitOf(HIDS.product)).toBeUndefined();
        // The core of depot docks into the order of safety, which the tree holds.
        const depot = unitIndexOf({ packages: [{ configurations: dependentPackage('a1').configurations, ownBundle: DEPOT }], documents: v1Tree(), isSystem });
        expect(depot.unitOf(HIDS.order)).toEqual({ bundle: SAFETY });
    });

    it('reads a document of the tree as its bundle and the feature its key names', () => {
        const index = safetyIndex([], [...parsed(masterdataSeed()), ...parsed(masterdataFeatureSeed())]);

        expect(index.unitOf(HIDS.title)).toEqual({ bundle: MASTERDATA });
        expect(index.unitOf(MASTERDATA_FEATURE)).toEqual({ bundle: MASTERDATA, feature: MASTERDATA_FEATURE });
        expect(index.unitOf(MASTERDATA_FEATURE_FIELD)).toEqual({ bundle: MASTERDATA, feature: MASTERDATA_FEATURE });
    });

    it('reads the record of an app as the core of the bundle its manifest names', () => {
        const app = { _hid: DEPOT_APP_HID, type: 'app', bundle: DEPOT, name: 'depot-app', label: 'Depot' };

        expect(safetyIndex([], [app]).unitOf(DEPOT_APP_HID)).toEqual({ bundle: DEPOT });
    });

    it('takes the package of a co-activated app before the tree', () => {
        const index = unitIndexOf({
            packages: [{ configurations: dependentPackage('a1').configurations, ownBundle: DEPOT }, { configurations: featurePackage('v3').configurations, ownBundle: SAFETY }],
            documents: v1Tree(),
            isSystem,
        });

        expect(index.unitOf(HIDS.trackingMenu)).toEqual({ bundle: SAFETY });
        expect(index.unitOf(DEPOT_HIDS.ledgerNo)).toEqual({ bundle: DEPOT, feature: LEDGER });
        // The core of depot docks into the order of safety: the order stays safety's.
        expect(index.unitOf(HIDS.order)).toEqual({ bundle: SAFETY });
    });

    it('names a system object and a document of a system bundle system', () => {
        const systemField = { _hid: SYSTEM_FIELD, type: 'field', bundle: SYSTEM_BUNDLE, fieldType: 'string', name: 'remark' };
        const index = safetyIndex(featurePackage('v1').configurations, [...v1Tree(), systemField]);

        expect(index.unitOf(SIDEBAR_LAYOUT)).toBe('system');
        expect(index.unitOf(SYSTEM_BUNDLE)).toBe('system');
        expect(index.unitOf(SYSTEM_FIELD)).toBe('system');
    });

    // The test of a system hid reads the lists of the system: the index asks it once per hid.
    it('asks the test of a system object once per hid, however many documents and lookups name it', () => {
        const asked: Array<string> = [];
        const index = unitIndexOf({
            packages: [{ configurations: featurePackage('v1').configurations, ownBundle: SAFETY }],
            documents: v1Tree(),
            isSystem: (hid) => {
                asked.push(hid);
                return isSystem(hid);
            },
        });
        index.unitOf(HIDS.order);
        index.unitOf(HIDS.order);
        index.unitOf(SIDEBAR_LAYOUT);

        expect(asked.filter((hid, at) => asked.indexOf(hid) !== at)).toEqual([]);
        expect(index.unitOf(SIDEBAR_LAYOUT)).toBe('system');
    });

    it('knows no unit of a hid nobody holds, of a translation, or of a document marked deleted', () => {
        const deleted = { _hid: DELETED_MENU, type: 'menu', bundle: MASTERDATA, name: 'gone', deleted: true };
        const index = safetyIndex(featurePackage('v1').configurations, [...v1Tree(), deleted]);

        expect(index.unitOf(NOBODYS)).toBeUndefined();
        expect(index.unitOf(HIDS.coreTranslation)).toBeUndefined();
        expect(index.unitOf(HIDS.trackingTranslation)).toBeUndefined();
        expect(index.unitOf(DELETED_MENU)).toBeUndefined();
    });
});
