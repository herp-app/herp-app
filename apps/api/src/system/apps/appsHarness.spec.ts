import type { IConfigChange } from 'herp-types';
import {
    APP_HID, DEPOT_IMAGE, IMAGE, addApp, breakInstallRunAfter, holdRunLock, installedPair, isolateAppService, packageDependentImage, packageFeatureImage,
    recordInstalled, recordOf, registerOnCandidate, setupApps, stubInstallUsers, trackerOnlyStub, trackerStub, useAppDataPath, useFakeRuntime,
} from '../../../test/appsHarness.js';
import { DEPOT, DEPOT_APP_HID, dependentPackage } from '../../../test/delivery/dependentPackage.js';
import { BrokenOnPurpose, useDeliveryTree } from '../../../test/delivery/deliveryHarness.js';
import { BILLING, HIDS, SAFETY, TRACKING, featurePackage, masterdataSeed } from '../../../test/delivery/featurePackage.js';
import MigrationService from '../migrations/MigrationService.js';
import AppInstallDocumentService from './live/AppInstallDocument.js';
import { readFromImage } from './package/installationSource.js';

/**
 * @file Self-test of the feature helpers of the apps harness (test/appsHarness.ts), on the tree of
 * the delivery harness. `trackerOnlyStub` keeps the executor real: the install review of the v1
 * image of the feature package then answers `create` for a core menu, where `trackerStub` answers
 * `unchanged` for everything, so that row fills the image without the migrations that name a
 * feature. `trackerOnlyStub` finds a migration it marked by its key (_mid), as the real tracker
 * does. The image reader takes the key `feature` on a migration, which then runs only while that
 * feature is installed. And `breakInstallRunAfter` breaks a run right after the operation it names.
 *
 * For two apps: `installedPair` installs the safety app (X) with its consent, and only adds the depot
 * app (A, the dependent package) through the same service. `holdRunLock` holds the run lock of an
 * app until it is released, `recordOf` reads the record fields a run must not touch,
 * `registerOnCandidate` plays the candidate of any app coming up, by its hid and name, and
 * `recordInstalled` marks an app installed with the consent of its image, without a review.
 */

describe('the apps harness with the feature package', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath();
    const tree = useDeliveryTree('apps-harness', { test });

    /** The change the install review answers for the core menu orders. */
    async function coreMenuChange(): Promise<IConfigChange | undefined> {
        const { app, id } = await addApp(getRuntime(), { package: false });
        const info = await app.getInstallInfo(id);
        return info.changes.find((change) => change.hid === HIDS.ordersMenu);
    }

    it('with trackerOnlyStub, the install review of the v1 image answers create for the core menu', async () => {
        await tree.seed(masterdataSeed());
        packageFeatureImage(getRuntime(), 'v1', { featureMigrations: false });

        const real = trackerOnlyStub();
        try {
            expect(await coreMenuChange()).toEqual({ hid: HIDS.ordersMenu, kind: 'create' });
        } finally {
            real.restore();
        }

        // The other stub answers unchanged for everything: it replaces the executor too.
        const stubbed = trackerStub();
        try {
            expect(await coreMenuChange()).toEqual({ hid: HIDS.ordersMenu, kind: 'unchanged' });
        } finally {
            stubbed.restore();
        }
    });

    // A migration may name the feature it belongs to, so the image reader takes it.
    it('reads an image whose migrations name a feature, with the feature on each of them', async () => {
        packageFeatureImage(getRuntime(), 'v1');
        const read = await readFromImage(getRuntime(), IMAGE);
        expect((read.data.migrations ?? []).map((migration) => migration.feature)).toEqual(
            featurePackage('v1').migrations.map((migration) => migration.feature),
        );
        expect(read.data.migrations?.[1]?.feature).toBe(TRACKING);
    });

    it('with trackerOnlyStub, a migration the tracker marked is found by its key, as the real tracker finds it', async () => {
        const stub = trackerOnlyStub();
        try {
            const tracker = MigrationService.getInstance().tracker;
            const key = 'AppMigration.shipping-svc.1.2.0.2b88401f62e8';
            expect(await tracker.isApplied(key)).toBe(false);
            await tracker.markApplied({ _mid: key, source: 'shipping-svc', sequence: 0, bundle: 'safety', label: 'Billing note', operations: [] });
            expect(await tracker.isApplied(key)).toBe(true);
            expect([...stub.applied]).toEqual([key]);
        } finally {
            stub.restore();
        }
    });

    it('breakInstallRunAfter records the operation, then throws, and only after the one it names', () => {
        const run = AppInstallDocumentService.getInstance();
        const broken = breakInstallRunAfter('ensureFeature', 'tracking');
        try {
            run.start('App.test', 'test');
            expect(() => run.operation('App.test', { index: 1, total: 2, action: 'ensureFeature', target: 'billing', status: 'done' })).not.toThrow();
            expect(() => run.operation('App.test', { index: 2, total: 2, action: 'ensureFeature', target: 'tracking', status: 'failed', error: 'x' })).not.toThrow();
            expect(() => run.operation('App.test', { index: 2, total: 2, action: 'ensureFeature', target: 'tracking', status: 'done' })).toThrow(BrokenOnPurpose);
            expect(run.getRun('App.test')?.log.map((entry) => entry.message)).toEqual([
                'ensureFeature billing',
                'ensureFeature tracking failed: x',
                'ensureFeature tracking',
            ]);
        } finally {
            broken.restore();
        }
    });
});

describe('the apps harness with two apps', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath({ updateConfirmTimeoutMs: 3000 });
    stubInstallUsers(test);
    const tree = useDeliveryTree('apps-harness-pair', { test, reloadOnApply: true });

    let tracker: ReturnType<typeof trackerOnlyStub>;

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        tracker = trackerOnlyStub();
    });

    afterEach(() => {
        tracker.restore();
    });

    it('installedPair installs the safety app with its consent and its choice, and only adds the depot app', async () => {
        const { app, xId, aId } = await installedPair(getRuntime(), { safetyFeatures: [TRACKING, BILLING] });

        expect(xId).toBe(APP_HID);
        expect(aId).toBe(DEPOT_APP_HID);
        expect(recordOf(app, xId)).toMatchObject({ installed: true, installedVersion: '1.1.0', label: 'Safety net', bundle: SAFETY });
        expect(String(recordOf(app, xId).installationChecksum)).toMatch(/^[0-9a-f]{64}$/);
        expect(recordOf(app, aId)).toMatchObject({ installed: false, label: 'Depot', bundle: DEPOT, version: '1.0.0' });
        expect(recordOf(app, aId).installationChecksum).toBeUndefined();
        const files = [...(await tree.files()).keys()];
        expect(files).toEqual(expect.arrayContaining(['safety/features/tracking/tracking.feature.yml', 'safety/features/billing/billing.feature.yml']));
        expect(files.filter((file) => file.startsWith('depot/'))).toEqual([]);
    });

    it('holdRunLock holds the run lock of an app until it is released', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());

        const held = holdRunLock(app, xId);
        expect([app.isRunning(xId), app.isRunning(aId)]).toEqual([true, false]);
        await expect(app.reapplyConfiguration(xId)).rejects.toThrow(/already running/);

        await held.release();
        expect(app.isRunning(xId)).toBe(false);
        await expect(app.reapplyConfiguration(xId)).resolves.toEqual({ reapplied: true });
    });

    it('registerOnCandidate plays the candidate of the depot app, by its hid and name', async () => {
        const { app, aId } = await installedPair(getRuntime());
        await app.getInstallInfo(aId, []);
        await app.installApp(aId, { features: [] });
        packageDependentImage(getRuntime(), 'a2');
        registerOnCandidate(getRuntime(), app, dependentPackage('a2').version, { bundle: DEPOT }, { hid: DEPOT_APP_HID, name: 'depot-svc' });
        await app.getUpdateInfo(aId);

        await app.updateApp(aId);

        expect(recordOf(app, aId)).toMatchObject({ installed: true, installedVersion: '1.1.0' });
    });

    it('packageDependentImage fills an image of its own with the dependent package', async () => {
        packageDependentImage(getRuntime(), 'a1');
        const { app, id } = await addApp(getRuntime(), { package: false, image: DEPOT_IMAGE, name: 'depot-svc' });

        expect(id).toBe(DEPOT_APP_HID);
        const { data } = await app.readInstallation(app.requireAppById(id));
        expect(data.configurations).toEqual(dependentPackage('a1').configurations);
        expect(data.migrations).toEqual(dependentPackage('a1').migrations);
    });

    it('recordInstalled marks the depot app installed with the consent of its image, which the consent gate of a reapply takes', async () => {
        const { app, aId } = await installedPair(getRuntime());

        await recordInstalled(app, aId);

        expect(recordOf(app, aId)).toMatchObject({ installed: true, installedVersion: '1.0.0' });
        expect(String(recordOf(app, aId).installationChecksum)).toMatch(/^[0-9a-f]{64}$/);
        // The record as the install and the reconcile read it, not only its values.
        const record = app.requireAppById(aId);
        expect([record.installed, record.installationChecksum]).toEqual([true, recordOf(app, aId).installationChecksum]);
        await expect(app.reapplyConfiguration(aId)).resolves.toEqual({ reapplied: true });
    });
});
