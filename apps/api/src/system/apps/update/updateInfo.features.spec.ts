import { jest } from '@jest/globals';
import * as yaml from 'js-yaml';
import type { IAppReviewData, IAppReviewFeature } from 'herp-types';
import {
    addApp, isolateAppService, packageFeatureImage, registerOnCandidate, setupApps, stubInstallUsers, trackerOnlyStub, useAppDataPath,
    useFakeRuntime,
} from '../../../../test/appsHarness.js';
import { fixtureHid } from '../../../../test/configTree/configTree.js';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { BILLING, CUSTOMS, HIDS, MASTERDATA, SAFETY, TRACKING, featurePackage, masterdataSeed, type FixtureVersion } from '../../../../test/delivery/featurePackage.js';
import MigrationService from '../../migrations/MigrationService.js';
import type AppService from '../AppService.js';
import { getUpdateInfo } from './updateInfo.js';
import { performUpdate } from './performUpdate.js';

/**
 * @file The review of an update with features: getUpdateInfo answers the features of the new
 * package with their state, and lists the documents, changes and migrations of the selected units
 * only. A feature that is not installed is off, also when it is new in this version (the review
 * shows 'off', no 'new'). A feature whose objects lie on the instance is already there and
 * selected, and runs the migrations of the update. A feature chosen now runs none. An update never
 * selects a feature by its default. A selected feature switches on the features of its package it
 * requires, also one that is new, and they run no migration either. A dock is reviewed as a dock,
 * and a choice the package cannot deliver is refused. Without a core that declares requires and
 * without a feature of another app to switch on, the review has no `requirements` and no
 * `alsoActivates` key. The consent is taken over the whole package, so it is the same for every
 * choice. The images carry the migrations of every unit. The function is called with the choice
 * directly: the pass-through of AppService.getUpdateInfo is pinned in
 * featureInstall.acceptance.spec.ts.
 */

const BUNDLE_FOLDER = 'safety';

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

/** The labels of the migrations the review lists. */
function migrationLabels(review: IAppReviewData): Array<string> {
    return (review.migrations ?? []).map((migration) => migration.label);
}

describe('the review of an update with features (getUpdateInfo)', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath({ updateConfirmTimeoutMs: 3000 });
    stubInstallUsers(test);
    const tree = useDeliveryTree('update-info-features', { test });

    let tracker: ReturnType<typeof trackerOnlyStub>;
    /** The labels of the app migrations that ran, in their order. */
    let migrated: Array<string>;
    let restore: Array<() => void> = [];

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        tracker = trackerOnlyStub();
        migrated = [];
        const migrations = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration').mockImplementation(async (_bundle, _source, label) => {
            migrated.push(label);
            return null;
        });
        restore = [() => migrations.mockRestore(), () => tracker.restore()];
    });

    afterEach(() => {
        for (const undo of restore) {
            undo();
        }
    });

    /**
     * Install v1 the way an operator does: review, then install. Without `features` the install
     * takes the default (tracking on); `[]` installs the core alone.
     */
    async function installedV1(features?: Array<string>): Promise<{ app: AppService; id: string }> {
        packageFeatureImage(getRuntime(), 'v1');
        const { app, id } = await addApp(getRuntime(), { package: false });
        await app.getInstallInfo(id);
        await app.installApp(id, features === undefined ? undefined : { features });
        return { app, id };
    }

    /**
     * Put a version into the image, with the migrations of every unit, and play its candidate
     * coming up. The candidate reports the bundle of the feature image's manifest.
     */
    function newVersion(app: AppService, version: FixtureVersion): void {
        packageFeatureImage(getRuntime(), version);
        registerOnCandidate(getRuntime(), app, featurePackage(version).version, { bundle: SAFETY });
    }

    /** Billing's menu and field as whole objects in core folders, as a hand-built tree holds them. */
    async function seedBillingObjects(): Promise<void> {
        const billing = featurePackage('v2').configurations.filter((document) => [HIDS.billingMenu, HIDS.invoiceNo].includes(String(document._hid)));
        const files: Record<string, string> = {};
        for (const { feature: _feature, ...document } of billing) {
            const folder = document.type === 'menu' ? 'menus' : 'fields';
            files[`${BUNDLE_FOLDER}/${folder}/${String(document.name)}.${String(document.type)}.yml`] = yaml.dump(document);
        }
        await tree.seed(files);
    }

    /** The consent of the update the review stored on the record. */
    function consentOf(app: AppService, id: string): string {
        return String(app.getAppById(id)?.values.updateChecksum);
    }

    it('shows customs, new in this version, as off and lists none of its documents', async () => {
        const { app, id } = await installedV1();
        newVersion(app, 'v2');

        const review: IAppReviewData = await getUpdateInfo(app, id);

        // A feature that is not installed is 'off', also when it is new.
        expect(unitsOf(review.features)).toEqual({ tracking: 'installed, selected', billing: 'off', customs: 'off' });
        for (const hid of [CUSTOMS, HIDS.customsMenu, HIDS.customsCode, HIDS.customsTranslation, BILLING, HIDS.billingMenu]) {
            expect(changedHids(review)).not.toContain(hid);
            expect(listedHids(review)).not.toContain(hid);
        }
        expect(changedHids(review)).toContain(HIDS.trackingMenu);
        expect(changedHids(review)).toEqual(listedHids(review));
        expect(migrationLabels(review)).toEqual(['core 1.2.0', 'tracking 1.2.0']);
        // No core declares requires, and no other app is switched on: the review has neither key.
        expect(review).not.toHaveProperty('requirements');
        expect(review).not.toHaveProperty('alsoActivates');
    });

    it('shows billing as already there and selected when its objects lie on the instance, with its migrations', async () => {
        const { app, id } = await installedV1();
        await seedBillingObjects();
        newVersion(app, 'v2');

        const review = await getUpdateInfo(app, id);

        expect(unitsOf(review.features)).toEqual({ tracking: 'installed, selected', billing: 'alreadyThere, selected', customs: 'off' });
        expect(changedHids(review)).toEqual(expect.arrayContaining([BILLING, HIDS.billingMenu, HIDS.invoiceNo]));
        expect(changedHids(review)).not.toContain(HIDS.customsMenu);
        // An adopted feature runs the migrations of the update range.
        expect(migrationLabels(review)).toEqual(['core 1.2.0', 'tracking 1.2.0', 'billing 1.2.0']);
    });

    it('with a choice of billing lists its documents as created, runs none of its migrations, and keeps the consent', async () => {
        const { app, id } = await installedV1();
        newVersion(app, 'v2');

        await getUpdateInfo(app, id);
        const consent = consentOf(app, id);
        const review = await getUpdateInfo(app, id, [BILLING]);

        expect(consentOf(app, id)).toBe(consent);
        expect(unitsOf(review.features)).toEqual({ tracking: 'installed, selected', billing: 'off, selected', customs: 'off' });
        expect(review.changes?.find((change) => change.hid === HIDS.billingMenu)).toEqual({ hid: HIDS.billingMenu, kind: 'create', feature: BILLING });
        expect(review.changes?.find((change) => change.hid === BILLING)).toEqual({ hid: BILLING, kind: 'create', feature: BILLING });
        expect(changedHids(review)).not.toContain(HIDS.customsMenu);
        expect(changedHids(review)).toEqual(listedHids(review));
        expect(migrationLabels(review)).toEqual(['core 1.2.0', 'tracking 1.2.0']);
    });

    it('refuses a choice the new package cannot deliver as bad data, and stores no consent for it', async () => {
        const { app, id } = await installedV1();
        newVersion(app, 'v2');
        const before = app.getAppById(id)?.values.updateChecksum;

        await expect(getUpdateInfo(app, id, [UNKNOWN_FEATURE])).rejects.toMatchObject({
            status: 'badData',
            message: expect.stringContaining(`This app delivers no feature "${UNKNOWN_FEATURE}"`),
        });
        // A refused review shows nothing, so it arms no update.
        expect(app.getAppById(id)?.values.updateChecksum).toBe(before);
        await expect(app.updateApp(id)).rejects.toThrow();
    });

    it('never selects a feature that is off by its default: tracking, installed with none, stays off', async () => {
        const { app, id } = await installedV1([]);
        newVersion(app, 'v2');

        const review = await getUpdateInfo(app, id);

        // An update never uses enabledByDefault: only installed and adopted features run.
        expect(unitsOf(review.features)).toEqual({ tracking: 'off', billing: 'off', customs: 'off' });
        for (const hid of [TRACKING, HIDS.trackingMenu, HIDS.trackingCode, HIDS.trackingForm]) {
            expect(changedHids(review)).not.toContain(hid);
            expect(listedHids(review)).not.toContain(hid);
        }
        expect(migrationLabels(review)).toEqual(['core 1.2.0']);
    });

    // Billing requires tracking: chosen while tracking is off, it switches tracking on too. Tracking's
    // form is then created, and billing's placement into it is a dock.
    it('with billing chosen while tracking is off switches tracking on too, and lists tracking\'s form and billing\'s dock into it', async () => {
        const { app, id } = await installedV1([]);
        newVersion(app, 'v2');

        const review = await getUpdateInfo(app, id, [BILLING]);

        expect(unitsOf(review.features)).toEqual({ tracking: 'off, selected', billing: 'off, selected', customs: 'off' });
        expect(review.features?.find((feature) => feature.hid === TRACKING)?.requiredBy).toEqual([BILLING]);
        expect(review.changes?.filter((change) => change.hid === HIDS.trackingForm)).toEqual([
            { hid: HIDS.trackingForm, kind: 'create', feature: TRACKING },
            { hid: HIDS.trackingForm, kind: 'update', dock: true, feature: BILLING },
        ]);
        // Tracking is switched on now: it runs no migration, as at a first install.
        expect(migrationLabels(review)).toEqual(['core 1.2.0']);
    });

    // A new version lets tracking, which is installed, require customs, which is new: the update
    // switches customs on with it, and runs no migration of customs.
    it('switches on customs, which the installed tracking requires in the new version, without its migrations', async () => {
        const { app, id } = await installedV1();
        packageFeatureImage(getRuntime(), 'v2', { package: { trackingNeedsCustoms: true } });
        registerOnCandidate(getRuntime(), app, featurePackage('v2').version, { bundle: SAFETY });

        const review = await getUpdateInfo(app, id);

        expect(unitsOf(review.features)).toEqual({ tracking: 'installed, selected', billing: 'off', customs: 'off, selected' });
        expect(review.features?.find((feature) => feature.hid === CUSTOMS)?.requiredBy).toEqual([TRACKING]);
        expect(review.features?.find((feature) => feature.hid === TRACKING)?.requires).toEqual([
            { bundle: MASTERDATA, label: 'Masterdata', state: 'installed' },
            { bundle: SAFETY, feature: CUSTOMS, label: 'Customs', state: 'activatesAlso' },
        ]);
        expect(migrationLabels(review)).toEqual(['core 1.2.0', 'tracking 1.2.0']);

        await app.exclusively(id, () => performUpdate(app, id));

        expect(app.getAppById(id)?.values.installedVersion).toBe('1.2.0');
        expect(migrated).toEqual(['core 1.2.0', 'tracking 1.2.0']);
        expect([...(await tree.files()).keys()]).toContain('safety/features/customs/customs.feature.yml');
    });

    // The update runs only the migrations of the features of its run, and the review lists the same.
    it('lists the migrations the update runs for the same choice', async () => {
        const { app, id } = await installedV1();
        newVersion(app, 'v2');

        const review = await getUpdateInfo(app, id, [BILLING]);
        await app.exclusively(id, () => performUpdate(app, id, undefined, { features: [BILLING] }));

        expect(migrated).toEqual(['core 1.2.0', 'tracking 1.2.0']);
        expect(migrated).toEqual(migrationLabels(review));
    });
});
