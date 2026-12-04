import { jest } from '@jest/globals';
import {
    addApp, isolateAppService, packageFeatureImage, registerOnCandidate, setupApps, stubInstallUsers, trackerOnlyStub, useAppDataPath, useFakeRuntime,
} from '../../../../test/appsHarness.js';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { BILLING, SAFETY, TRACKING, featurePackage, masterdataSeed, type FixtureVersion } from '../../../../test/delivery/featurePackage.js';
import type { ServiceConfiguration } from '../configuration/appConfigurationGroups.js';
import MigrationService from '../../migrations/MigrationService.js';
import UserService from '../../user/UserService.js';
import type AppService from '../AppService.js';
import { performInstall } from '../install/performInstall.js';
import { performUpdate } from '../update/performUpdate.js';

/**
 * @file Spec of `hasFeatures` on the app record: whether the package the operator agreed to ships
 * at least one feature yml. The install and the update write it from the package they deliver, also
 * as a reconcile: true, or left out when the package ships no feature (absent counts as false). It
 * says what the package offers, not what is switched on, so a package with features sets it also
 * when no feature is chosen. The uninstall forgets it with the consent. A reapply and the later
 * activation never change it. The packages are versions of the feature fixture (featurePackage.ts)
 * and their core alone, which ships no feature.
 */

/** The documents of the core of a version: no feature yml and no document of a feature. */
function coreOf(version: FixtureVersion): Array<ServiceConfiguration> {
    return featurePackage(version).configurations.filter((document) => document.type !== 'feature' && document.feature === undefined);
}

describe('whether the consented package ships features, on the app record', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath({ updateConfirmTimeoutMs: 3000 });
    stubInstallUsers(test);
    const tree = useDeliveryTree('has-features', { test });

    let tracker: ReturnType<typeof trackerOnlyStub>;
    let restoreMigrations: () => void = () => undefined;

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        // After the harness swapped MigrationService: the stubs sit on the instance the run uses.
        tracker = trackerOnlyStub();
        const migrations = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration').mockResolvedValue(null);
        restoreMigrations = () => migrations.mockRestore();
    });

    afterEach(() => {
        restoreMigrations();
        tracker.restore();
    });

    /** Fill the image with a version of the package, or with its core alone. */
    function packaged(version: FixtureVersion, shipsFeatures: boolean): void {
        packageFeatureImage(getRuntime(), version, shipsFeatures ? {} : { featureMigrations: false, configurations: coreOf(version) });
    }

    /** Add the app with a version of the package and install it with no feature chosen. */
    async function installed(version: FixtureVersion, shipsFeatures: boolean): Promise<{ app: AppService; id: string }> {
        packaged(version, shipsFeatures);
        const { app, id } = await addApp(getRuntime(), { package: false });
        await app.getInstallInfo(id, []);
        await app.installApp(id, { features: [] });
        return { app, id };
    }

    /** Put a newer version into the image, review it and update to it. */
    async function updated(app: AppService, id: string, version: FixtureVersion, shipsFeatures: boolean): Promise<void> {
        packaged(version, shipsFeatures);
        // The candidate reports the bundle of the feature image's manifest.
        registerOnCandidate(getRuntime(), app, featurePackage(version).version, { bundle: SAFETY });
        await app.getUpdateInfo(id);
        await app.updateApp(id);
    }

    /** The value on the record. */
    function flagOf(app: AppService, id: string): boolean | undefined {
        return app.requireAppById(id).values.hasFeatures;
    }

    it('is set by an install of a package with features, also when no feature is chosen', async () => {
        const { app, id } = await installed('v1', true);

        expect(app.requireAppById(id).values.installed).toBe(true);
        expect(flagOf(app, id)).toBe(true);
    });

    it('is left out by an install of a package without features', async () => {
        const { app, id } = await installed('v1', false);

        expect(app.requireAppById(id).values.installed).toBe(true);
        expect(flagOf(app, id)).toBeUndefined();
    });

    // A reconcile installs on a fresh host under the consent the record carries.
    it('is set by a reconcile that installs a package with features', async () => {
        packaged('v1', true);
        const { app, id } = await addApp(getRuntime(), { package: false });
        await app.getInstallInfo(id);
        const record = app.requireAppById(id);
        record.values.installed = true;
        record.values.installedVersion = featurePackage('v1').version;

        await app.exclusively(id, () => performInstall(app, id, true));

        expect(flagOf(app, id)).toBe(true);
    });

    it('is set by an update that brings the first feature', async () => {
        const { app, id } = await installed('v1', false);
        expect(flagOf(app, id)).toBeUndefined();

        await updated(app, id, 'v2', true);

        expect(app.requireAppById(id).values.installedVersion).toBe('1.2.0');
        expect(flagOf(app, id)).toBe(true);
    });

    it('is cleared by an update whose package ships no feature any more', async () => {
        const { app, id } = await installed('v1', true);
        expect(flagOf(app, id)).toBe(true);

        await updated(app, id, 'v2', false);

        expect(app.requireAppById(id).values.installedVersion).toBe('1.2.0');
        expect(flagOf(app, id)).toBeUndefined();
    });

    // A reconcile updates a host that is behind to the version and the consent the record carries.
    it('is set by a reconcile that updates to a package with features', async () => {
        const { app, id } = await installed('v1', false);
        packaged('v2', true);
        registerOnCandidate(getRuntime(), app, featurePackage('v2').version, { bundle: SAFETY });
        // Another host reviewed and finished the update, and its record came here.
        await app.getUpdateInfo(id);
        const values = app.requireAppById(id).values;
        values.installationChecksum = String(values.updateChecksum);
        values.updateChecksum = undefined;
        values.installedVersion = featurePackage('v2').version;
        values.version = featurePackage('v2').version;

        await app.exclusively(id, () => performUpdate(app, id, { fromVersion: featurePackage('v1').version }));

        expect(flagOf(app, id)).toBe(true);
    });

    it('is forgotten by the uninstall, with the consent', async () => {
        const { app, id } = await installed('v1', true);
        test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);

        await app.uninstallApp(id);

        expect(app.requireAppById(id).values.installed).toBe(false);
        expect(flagOf(app, id)).toBeUndefined();
    });

    it('is left as it is by a reapply and by the later activation', async () => {
        const { app, id } = await installed('v1', true);

        await app.reapplyConfiguration(id);
        await app.activateFeatures(id, [TRACKING]);
        expect(flagOf(app, id)).toBe(true);

        // A record written before the field existed: neither run writes it.
        app.requireAppById(id).values.hasFeatures = undefined;
        await app.reapplyConfiguration(id);
        await app.activateFeatures(id, [BILLING]);
        expect(flagOf(app, id)).toBeUndefined();
    });
});
