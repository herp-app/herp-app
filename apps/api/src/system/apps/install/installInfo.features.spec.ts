import * as yaml from 'js-yaml';
import type { IAppReviewData, IAppReviewFeature } from 'herp-types';
import {
    addApp, isolateAppService, packageFeatureImage, packageImage, setupApps, stubInstallUsers, trackerOnlyStub, useAppDataPath,
    useFakeRuntime,
} from '../../../../test/appsHarness.js';
import { fixtureHid } from '../../../../test/configTree/configTree.js';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { WAREHOUSE } from '../../../../test/delivery/dependentPackage.js';
import { BILLING, HIDS, MASTERDATA, SAFETY, TRACKING, featurePackage, masterdataSeed, withRequires } from '../../../../test/delivery/featurePackage.js';
import type AppService from '../AppService.js';
import { getInstallInfo } from './installInfo.js';

/**
 * @file The review of an install with features: getInstallInfo answers the features of
 * the package with their state, and lists the documents and changes of the selected units only.
 * Without a choice the features on by default are selected. A selected feature switches on the
 * features of its package it requires, and each entry of its requires says how this instance meets
 * it. A dock is reviewed as a dock. The consent is taken over the
 * whole package, so it is the same for every choice. A package without features answers with no
 * `features` key. A core that declares requires is answered under `requirements`, each entry with
 * its state, and refuses the review when the instance lacks a bundle it needs, arming nothing.
 * Without such a core and without a feature of another app to switch on, the review has no
 * `requirements` and no `alsoActivates` key. The function is called with the choice directly: the pass-through of
 * AppService.getInstallInfo is pinned in featureInstall.acceptance.spec.ts.
 */

/** A Feature hid this package delivers no feature of: the namesake of tracking in another bundle. */
const UNKNOWN_FEATURE = fixtureHid('Feature', 'featureNamesake');

/** Every feature of a review as `<state>` or `<state>, selected`, by its name. */
function unitsOf(features: ReadonlyArray<IAppReviewFeature> | undefined): Record<string, string> {
    return Object.fromEntries((features ?? []).map((feature) => [feature.name, feature.selected ? `${feature.state}, selected` : feature.state]));
}

/** The hids the review lists as changes. */
function changedHids(review: IAppReviewData): Array<string> {
    return (review.changes ?? []).map((change) => change.hid);
}

/** The hids of the documents the review lists. */
function listedHids(review: IAppReviewData): Array<string> {
    return (review.configurations ?? []).map((document) => String(document._hid));
}

describe('the review of an install with features (getInstallInfo)', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath();
    stubInstallUsers(test);
    const tree = useDeliveryTree('install-info-features', { test });

    let tracker: ReturnType<typeof trackerOnlyStub>;

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        tracker = trackerOnlyStub();
    });

    afterEach(() => {
        tracker.restore();
    });

    /** Add the app with an image of v1 of the feature package. */
    async function added(): Promise<{ app: AppService; id: string }> {
        packageFeatureImage(getRuntime(), 'v1', { featureMigrations: false });
        return addApp(getRuntime(), { package: false });
    }

    /** The consent the review stored on the record. */
    function consentOf(app: AppService, id: string): string {
        return String(app.getAppById(id)?.values.installationChecksum);
    }

    // The requirement of tracking is met: masterdata lies on this instance.
    it('without a choice selects tracking, which is on by default, and lists none of the documents of billing', async () => {
        const { app, id } = await added();

        const review: IAppReviewData = await getInstallInfo(app, id);

        expect(unitsOf(review.features)).toEqual({ tracking: 'off, selected', billing: 'off' });
        expect(review.features?.find((feature) => feature.hid === TRACKING)).toEqual({
            hid: TRACKING, bundle: SAFETY, name: 'tracking', label: 'Tracking', enabledByDefault: true,
            requires: [{ bundle: MASTERDATA, label: 'Masterdata', state: 'installed' }], state: 'off', selected: true,
        });
        expect(changedHids(review)).toEqual(expect.arrayContaining([TRACKING, HIDS.trackingMenu, HIDS.trackingCode]));
        for (const hid of [BILLING, HIDS.billingMenu, HIDS.invoiceNo, HIDS.billingTranslation]) {
            expect(changedHids(review)).not.toContain(hid);
            expect(listedHids(review)).not.toContain(hid);
        }
        // One change per listed document, in the same order.
        expect(changedHids(review)).toEqual(listedHids(review));
        // No core declares requires, and no other app is switched on: the review has neither key.
        expect(review).not.toHaveProperty('requirements');
        expect(review).not.toHaveProperty('alsoActivates');
    });

    it('with a choice lists the units of that choice only, and keeps the consent over the whole package', async () => {
        const { app, id } = await added();

        await getInstallInfo(app, id);
        const consent = consentOf(app, id);
        const coreOnly = await getInstallInfo(app, id, []);
        expect(consentOf(app, id)).toBe(consent);
        const both = await getInstallInfo(app, id, [BILLING, TRACKING]);
        expect(consentOf(app, id)).toBe(consent);

        expect(unitsOf(coreOnly.features)).toEqual({ tracking: 'off', billing: 'off' });
        expect(changedHids(coreOnly)).not.toContain(HIDS.trackingMenu);
        expect(listedHids(coreOnly)).not.toContain(TRACKING);
        expect(changedHids(coreOnly)).toContain(HIDS.ordersMenu);

        expect(unitsOf(both.features)).toEqual({ tracking: 'off, selected', billing: 'off, selected' });
        expect(both.changes?.find((change) => change.hid === HIDS.billingMenu)).toEqual({ hid: HIDS.billingMenu, kind: 'create', feature: BILLING });
        expect(changedHids(both)).toEqual(listedHids(both));
    });

    // Billing requires tracking: chosen alone, it switches tracking on too. Tracking's form is then
    // created, and billing's placement into it is a dock.
    it('with billing alone switches tracking on too, and lists tracking\'s form and billing\'s dock into it', async () => {
        const { app, id } = await added();

        const review = await getInstallInfo(app, id, [BILLING]);

        expect(unitsOf(review.features)).toEqual({ tracking: 'off, selected', billing: 'off, selected' });
        expect(review.features?.find((feature) => feature.hid === TRACKING)?.requiredBy).toEqual([BILLING]);
        // The roles come from the whole package: billing's document is only a dock into the form of
        // tracking, never a new object.
        expect(review.changes?.filter((change) => change.hid === HIDS.trackingForm)).toEqual([
            { hid: HIDS.trackingForm, kind: 'create', feature: TRACKING },
            { hid: HIDS.trackingForm, kind: 'update', dock: true, feature: BILLING },
        ]);
    });

    it('refuses a choice the package cannot deliver as bad data, and stores no consent for it', async () => {
        const { app, id } = await added();
        const before = app.getAppById(id)?.values.installationChecksum;

        await expect(getInstallInfo(app, id, [UNKNOWN_FEATURE])).rejects.toMatchObject({
            status: 'badData',
            message: expect.stringContaining(`This app delivers no feature "${UNKNOWN_FEATURE}"`),
        });
        // A refused review shows nothing, so it arms no install.
        expect(app.getAppById(id)?.values.installationChecksum).toBe(before);
        await expect(app.installApp(id)).rejects.toThrow();
    });

    it('a reinstall with the yml of billing in the tree shows billing installed and lists its documents', async () => {
        const { app, id } = await added();
        const billingYml = featurePackage('v1').configurations.find((document) => document._hid === BILLING);
        await tree.seed({ 'safety/features/billing/billing.feature.yml': yaml.dump(billingYml) });

        const review = await getInstallInfo(app, id);

        expect(unitsOf(review.features)).toEqual({ tracking: 'off, selected', billing: 'installed, selected' });
        expect(changedHids(review)).toEqual(expect.arrayContaining([HIDS.billingMenu, HIDS.invoiceNo]));
    });

    it('a package without features answers no features key and lists every document', async () => {
        const core = featurePackage('v1').configurations.filter((document) => document.type !== 'feature' && document.feature === undefined);
        packageImage(getRuntime(), { bundle: SAFETY, version: '1.1.0' }, { config: core.map((document, index) => ({ name: `${index}.yml`, content: yaml.dump(document) })) });
        const { app, id } = await addApp(getRuntime(), { package: false });

        const review = await getInstallInfo(app, id, []);

        expect(review).not.toHaveProperty('features');
        expect(review).not.toHaveProperty('requirements');
        expect(review).not.toHaveProperty('alsoActivates');
        expect(listedHids(review)).toEqual(core.map((document) => String(document._hid)));
        expect(changedHids(review)).toEqual(listedHids(review));
    });

    it('answers the requirements of a core that declares requires, each with its state', async () => {
        packageFeatureImage(getRuntime(), 'v1', { featureMigrations: false, configurations: withRequires(featurePackage('v1').configurations, SAFETY, [{ bundle: MASTERDATA, label: 'Masterdata' }]) });
        const { app, id } = await addApp(getRuntime(), { package: false });

        const review = await getInstallInfo(app, id, []);

        expect(review.requirements).toEqual([{ bundle: SAFETY, requires: [{ bundle: MASTERDATA, label: 'Masterdata', state: 'installed' }] }]);
    });

    it('refuses an app whose core requires a bundle this instance does not have, and stores no consent for it', async () => {
        packageFeatureImage(getRuntime(), 'v1', { featureMigrations: false, configurations: withRequires(featurePackage('v1').configurations, SAFETY, [{ bundle: WAREHOUSE, label: 'Warehouse' }]) });
        const { app, id } = await addApp(getRuntime(), { package: false });

        await expect(getInstallInfo(app, id, [])).rejects.toMatchObject({
            status: 'badData',
            message: `The app cannot be delivered as asked:\n- the core of "safety" needs "Warehouse" (${WAREHOUSE}), which this instance does not have — install "Warehouse" first`,
        });
        expect(app.getAppById(id)?.values.installationChecksum).toBeUndefined();
    });
});
