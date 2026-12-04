import { jest } from '@jest/globals';
import * as yaml from 'js-yaml';
import type { IAppReviewFeature } from 'herp-types';
import {
    IMAGE, addApp, holdRunLock, installedPair, isolateAppService, packageFeatureImage, recordOf as recordOfApp, registerOnCandidate, setupApps, stubInstallUsers,
    trackerOnlyStub, useAppDataPath, useFakeRuntime, wholeRecordOf,
} from '../../../../test/appsHarness.js';
import { breakAfter, recordOperations, useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { DEPOT_HIDS, INVOICING, LEDGER, dependentPackage } from '../../../../test/delivery/dependentPackage.js';
import { BILLING, CUSTOMS, HIDS, MASTERDATA, SAFETY, TRACKING, featurePackage, masterdataSeed, type FixtureVersion } from '../../../../test/delivery/featurePackage.js';
import MigrationService from '../../migrations/MigrationService.js';
import type AppService from '../AppService.js';
import AppInstallDocumentService, { ACTIVATION_STEPS, INSTALL_STEPS } from '../live/AppInstallDocument.js';
import { activateFeatures, getFeatureInfo } from './activateFeatures.js';

/**
 * @file Spec of the later activation of features, on the tree of
 * the delivery harness with an image of the versioned feature package. The activation is built on the
 * reapply: a consent of the old format is refused with its own hint, the package must hash to the
 * consent on record under the installed version, and then the
 * core, the installed features and the chosen ones are applied. A chosen feature's yml goes first, its
 * docks last. No migration runs or is marked, though the package ships one for every feature, and the
 * record and its checksums stay as they were. The selection is validated against the instance before
 * the first write, and a dock is told from an owner by the whole package. A chosen feature that
 * requires a feature whose yml lies marked deleted is refused with its path. Its review answers the
 * features with their state and the changes of that selection (no `requirements` and no
 * `alsoActivates` key where nothing needs them), refuses a choice the plan refuses,
 * and re-arms no consent. Without a choice it is not refused for switching on nothing, also when a
 * feature already there needs a feature that is off, while an empty choice is refused then. Any
 * other line of the plan refuses it without a choice too. A feature adopted because a whole
 * object of it already lies on the instance is named as activated too, and a chosen
 * feature whose objects are already there switches on when it is chosen alone. A package that
 * no longer matches names the version that waits, or, when none waits, says the version must be
 * raised. The activation runs under the run lock of the app, the review without it.
 * The update review of AppService passes the choice on.
 *
 * The activation writes the live document of the app, as an install and an update do: it starts
 * once the plan is made, with the steps validation and configuration, reports the operations it
 * applies and ends done, or failed at the step that broke. A problem of the plan is refused in the
 * step validation with the same line. The checks before the plan (the run lock, the consent) only
 * refuse and leave the last run of the app as it was.
 *
 * A chosen feature that needs a feature another installed app has off (the depot app A on the
 * safety app X) switches it on in that app first: X's part is reported with the operations of the
 * activation and comes before A's own, and the answer names it (alsoActivated). While X runs, the
 * activation is refused before any write, also when only a feature that A adopts (its objects
 * already lie on the instance) needs X. While X's part is applied, X is locked, so the hourly
 * update sweep does not move the image of X under it. The live document of A shows the step
 * dependencies right after the validation, with what it switched on in X, and ends failed at that
 * step when X's part breaks, with the line that asks to reapply X. The last run of X stays as it
 * was.
 */

const BUNDLE_FOLDER = 'safety';
const TRACKING_FOLDER = `${BUNDLE_FOLDER}/features/tracking`;
const BILLING_FOLDER = `${BUNDLE_FOLDER}/features/billing`;
const CUSTOMS_FOLDER = `${BUNDLE_FOLDER}/features/customs`;
const TRACKING_MENU = `${TRACKING_FOLDER}/menus/tracking.menu.yml`;
const TRACKING_FORM = `${TRACKING_FOLDER}/forms/trackingForm.form.yml`;
const TRACKING_YML = `${TRACKING_FOLDER}/tracking.feature.yml`;
/** The bundle yml of masterdata, which the core of tracking needs. */
const MASTERDATA_YML = 'masterdata/masterdata.bundle.yml';
/** A feature this package does not deliver. */
const UNKNOWN_FEATURE = 'Feature.6b0eaece8a0c1b8020413c4d';
/** A field of this instance that holds billing's name invoiceNo under another hid. */
const NAMESAKE_FIELD = 'Field__string.6b0eaece3fcef2e0396b07e1';

/** The keys of the steps of the last run of an app in its live document, each with its state. */
function stepsOf(appHid: string): Array<string> {
    return (AppInstallDocumentService.getInstance().getRun(appHid)?.steps ?? []).map((step) => `${step.key} ${step.status}`);
}

/** The steps the runs mark in the live document while `run` runs, in the order they are marked. */
async function stepsMarkedBy(run: () => Promise<unknown>): Promise<Array<string>> {
    const live = AppInstallDocumentService.getInstance();
    const setStep = live.setStep.bind(live);
    const marked: Array<string> = [];
    const spy = jest.spyOn(live, 'setStep').mockImplementation((appHid, key, status, error) => {
        marked.push(`${key} ${status}`);
        setStep(appHid, key, status, error);
    });
    await run().finally(() => spy.mockRestore());
    return marked;
}

/** Every feature of a review as `<state>` or `<state>, selected`, by its name. */
function unitsOf(features: ReadonlyArray<IAppReviewFeature> | undefined): Record<string, string> {
    return Object.fromEntries((features ?? []).map((feature) => [feature.name, feature.selected ? `${feature.state}, selected` : feature.state]));
}

describe('the later activation of features', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath();
    stubInstallUsers(test);
    const tree = useDeliveryTree('feature-activation', { test });

    let tracker: ReturnType<typeof trackerOnlyStub>;
    /** The labels of the app migrations that ran. */
    let migrated: Array<string>;
    let restoreMigrations: () => void = () => undefined;

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        // After the harness swapped MigrationService: the stubs sit on the instance the run uses.
        tracker = trackerOnlyStub();
        migrated = [];
        const migrations = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration').mockImplementation(async (_bundle, _source, label) => {
            migrated.push(label);
            return null;
        });
        restoreMigrations = () => migrations.mockRestore();
    });

    afterEach(() => {
        restoreMigrations();
        tracker.restore();
    });

    /**
     * Add the app with an image of a version of the package and install it with its default. The
     * package ships the migrations of its features, so billing has some that must stay unrun.
     */
    async function installed(version: FixtureVersion): Promise<{ app: AppService; id: string }> {
        packageFeatureImage(getRuntime(), version, { featureMigrations: true });
        const { app, id } = await addApp(getRuntime(), { package: false });
        await app.getInstallInfo(id);
        await app.installApp(id);
        return { app, id };
    }

    /** The paths of the tree below a folder. */
    async function filesBelow(folder: string): Promise<Array<string>> {
        return [...(await tree.files()).keys()].filter((path) => path.startsWith(`${folder}/`));
    }

    /** The record fields an activation must never touch. */
    function recordOf(app: AppService, id: string): Record<string, unknown> {
        const values = app.getAppById(id)?.values;
        return {
            installed: values?.installed,
            version: values?.version,
            installedVersion: values?.installedVersion,
            installationChecksum: values?.installationChecksum,
            updateChecksum: values?.updateChecksum,
        };
    }

    it('writes billing\'s yml first, then its documents, and its dock into tracking\'s form last', async () => {
        const { app, id } = await installed('v2');
        const { ran, onOperation } = recordOperations();

        await expect(activateFeatures(app, id, [BILLING], onOperation)).resolves.toEqual({ activated: [BILLING] });

        expect(ran[0]).toBe('ensureFeature billing');
        const created = ran.filter((line) => /invoiceNo|billing/.test(line));
        expect(created.length).toBeGreaterThan(1);
        // The dock group runs after every owner group: the placement in tracking's form comes last.
        expect(ran.findIndex((line) => line.includes('trackingForm'))).toBeGreaterThan(ran.findIndex((line) => line.includes('invoiceNo')));
        expect(await filesBelow(BILLING_FOLDER)).toEqual(expect.arrayContaining([
            `${BILLING_FOLDER}/billing.feature.yml`,
            `${BILLING_FOLDER}/fields/invoiceNo.field.yml`,
            `${BILLING_FOLDER}/menus/billing.menu.yml`,
        ]));
        expect((await tree.files()).get(TRACKING_FORM)).toContain(HIDS.invoiceNo);
        expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
    });

    it('re-applies the installed units like a reapply', async () => {
        const { app, id } = await installed('v2');
        const delivered = (await tree.files()).get(TRACKING_MENU);
        if (delivered === undefined) {
            throw new Error('tracking\'s menu was not delivered');
        }
        // Somebody edited what tracking delivered.
        await tree.seed({ [TRACKING_MENU]: yaml.dump({ ...yaml.load(delivered) as Record<string, unknown>, label: 'Edited by hand' }) });

        await activateFeatures(app, id, [BILLING]);

        expect(yaml.load((await tree.files()).get(TRACKING_MENU) ?? '')).toMatchObject({ label: 'Tracking' });
    });

    it('names the features it adopts from objects already on the instance as activated, next to the chosen one', async () => {
        const { app, id } = await installed('v2');
        // Billing's menu lies on the instance as a whole object, as a hand-built tree holds it.
        const menu = featurePackage('v2').configurations.find((document) => document._hid === HIDS.billingMenu && document.type === 'menu');
        if (menu === undefined) {
            throw new Error('the package ships no menu of billing');
        }
        const { feature: _feature, ...stored } = menu;
        await tree.seed({ [`${BUNDLE_FOLDER}/menus/billing.menu.yml`]: yaml.dump(stored) });

        const activation = await activateFeatures(app, id, [CUSTOMS]);

        expect([...activation.activated].sort()).toEqual([BILLING, CUSTOMS].sort());
    });

    // A feature whose objects are already there is not installed: choosing it alone switches it on.
    it('switches on a chosen feature whose objects are already there, chosen alone', async () => {
        const { app, id } = await installed('v2');
        const menu = featurePackage('v2').configurations.find((document) => document._hid === HIDS.billingMenu && document.type === 'menu');
        if (menu === undefined) {
            throw new Error('the package ships no menu of billing');
        }
        const { feature: _feature, ...stored } = menu;
        await tree.seed({ [`${BUNDLE_FOLDER}/menus/billing.menu.yml`]: yaml.dump(stored) });
        const { ran, onOperation } = recordOperations();

        await expect(activateFeatures(app, id, [BILLING], onOperation)).resolves.toEqual({ activated: [BILLING] });

        expect(ran[0]).toBe('ensureFeature billing');
        expect(await filesBelow(BILLING_FOLDER)).toContain(`${BILLING_FOLDER}/billing.feature.yml`);
        expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
        expect(migrated).toEqual([]);
    });

    it('runs no migration, marks none, and leaves the record and its checksums as they were', async () => {
        const { app, id } = await installed('v2');
        const record = recordOf(app, id);
        const marked = [...tracker.applied];
        const versions = new Map(tracker.versions);

        await activateFeatures(app, id, [BILLING]);

        expect(migrated).toEqual([]);
        expect([...tracker.applied]).toEqual(marked);
        expect(tracker.versions).toEqual(versions);
        expect(recordOf(app, id)).toEqual(record);
    });

    it('reviews the features with their state and the chosen feature\'s documents as create, and re-arms no consent', async () => {
        const { app, id } = await installed('v2');
        const record = recordOf(app, id);
        const before = await tree.files();

        const chosen = await getFeatureInfo(app, id, [BILLING]);
        const none = await getFeatureInfo(app, id);

        // A feature that is not installed is 'off', also when it is new.
        expect(unitsOf(chosen.features)).toEqual({ tracking: 'installed, selected', billing: 'off, selected', customs: 'off' });
        expect((chosen.changes ?? []).filter((change) => change.kind === 'create').map((change) => change.hid)).toEqual(expect.arrayContaining([BILLING, HIDS.invoiceNo, HIDS.billingMenu]));
        expect(chosen.migrations).toEqual([]);
        expect(chosen.version).toBe('1.2.0');
        expect(chosen.installedVersion).toBe('1.2.0');
        expect(unitsOf(none.features)).toEqual({ tracking: 'installed, selected', billing: 'off', customs: 'off' });
        expect((none.changes ?? []).map((change) => change.hid)).not.toContain(HIDS.billingMenu);
        // No core declares requires, and no other app is switched on: the review has neither key.
        expect(chosen).not.toHaveProperty('requirements');
        expect(chosen).not.toHaveProperty('alsoActivates');
        expect(recordOf(app, id)).toEqual(record);
        expect(await tree.files()).toEqual(before);
    });

    // Billing's objects are already there, so billing is on by itself and needs tracking, which
    // is off. The review without a choice shows that state and does not refuse it. An empty choice is
    // refused as the run is: its plan switches on tracking, though no chosen feature does.
    it('answers the review without a choice when a feature already there needs a feature that is off, and refuses an empty choice', async () => {
        packageFeatureImage(getRuntime(), 'v2', { featureMigrations: true });
        const { app, id } = await addApp(getRuntime(), { package: false });
        await app.getInstallInfo(id, []);
        await app.installApp(id, { features: [] });
        const menu = featurePackage('v2').configurations.find((document) => document._hid === HIDS.billingMenu && document.type === 'menu');
        if (menu === undefined) {
            throw new Error('the package ships no menu of billing');
        }
        const { feature: _feature, ...stored } = menu;
        await tree.seed({ [`${BUNDLE_FOLDER}/menus/billing.menu.yml`]: yaml.dump(stored) });
        const before = await tree.files();

        const review = await getFeatureInfo(app, id);

        expect(unitsOf(review.features)).toEqual({ tracking: 'off, selected', billing: 'alreadyThere, selected', customs: 'off' });
        expect(review.features?.find((feature) => feature.hid === TRACKING)?.requiredBy).toEqual([BILLING]);
        await expect(getFeatureInfo(app, id, [])).rejects.toThrow('The activation switches on no feature');
        await expect(activateFeatures(app, id, [])).rejects.toThrow('The activation switches on no feature');
        expect(await tree.files()).toEqual(before);
    });

    // Without a choice only the line for switching on nothing is dropped. Tracking is installed and
    // needs the core of masterdata, which is marked deleted after the install: the review without a
    // choice is refused with that line, so the app page says why nothing can be switched on.
    it('refuses the review without a choice for a requirement the instance no longer meets, before any write', async () => {
        const { app, id } = await installed('v1');
        const bundle = yaml.load(masterdataSeed()[MASTERDATA_YML] ?? '') as Record<string, unknown>;
        await tree.seed({ [MASTERDATA_YML]: yaml.dump({ ...bundle, deleted: true }) });
        const before = await tree.files();
        const line = `feature "tracking" needs "Masterdata" (${MASTERDATA}), which this instance does not have — install "Masterdata" first`;

        // The whole message: that line and no other.
        await expect(getFeatureInfo(app, id)).rejects.toThrow(new Error(`The app cannot be delivered as asked:\n- ${line}`));

        expect(await tree.files()).toEqual(before);
    });

    it('refuses a package that no longer matches the consent at the review and at the run, before any write, with the hint to update', async () => {
        const { app, id } = await installed('v1');
        packageFeatureImage(getRuntime(), 'v2', { featureMigrations: true });
        const before = await tree.files();

        await expect(getFeatureInfo(app, id, [BILLING])).rejects.toThrow(/version 1\.2\.0 is waiting.*update first/i);
        await expect(activateFeatures(app, id, [BILLING])).rejects.toThrow(/version 1\.2\.0 is waiting.*update first/i);

        expect(await tree.files()).toEqual(before);
    });

    // A rebuilt image or an external app can change its package and keep its version. No update
    // waits then, so the refusal must not send the operator to one.
    it('refuses a package that changed without a new version with the hint to raise the version, not to update', async () => {
        const { app, id } = await installed('v1');
        // The same version 1.1.0, but without the migrations of the features.
        packageFeatureImage(getRuntime(), 'v1', { featureMigrations: false });
        await expect(app.getPendingUpdate(id)).resolves.toBeUndefined();
        const before = await tree.files();

        for (const run of [() => getFeatureInfo(app, id, [BILLING]), () => activateFeatures(app, id, [BILLING])]) {
            const refusal = await run().then(() => undefined, (error: unknown) => error);
            expect(refusal).toBeInstanceOf(Error);
            expect(String(refusal)).toMatch(/no newer version is waiting.*raise the version/i);
            expect(String(refusal)).not.toMatch(/update first/i);
        }

        expect(await tree.files()).toEqual(before);
    });

    it('refuses a consent of the old format at the review and at the run, before any write', async () => {
        const { app, id } = await installed('v1');
        const installedApp = app.getAppById(id);
        if (installedApp === undefined) {
            throw new Error('the app was not added');
        }
        // A consent written before the current integrity format: not 64 hex digits.
        installedApp.values.installationChecksum = 'old-format';
        const before = await tree.files();

        await expect(getFeatureInfo(app, id, [BILLING])).rejects.toThrow(/predates the current integrity format/);
        await expect(activateFeatures(app, id, [BILLING])).rejects.toThrow(/predates the current integrity format/);

        expect(await tree.files()).toEqual(before);
    });

    it('refuses a choice that names only installed features, before any write', async () => {
        const { app, id } = await installed('v1');
        const before = await tree.files();

        await expect(activateFeatures(app, id, [TRACKING])).rejects.toThrow('The activation switches on no feature');
        await expect(activateFeatures(app, id, [])).rejects.toThrow('The activation switches on no feature');

        expect(await tree.files()).toEqual(before);
    });

    it('refuses a choice the plan refuses at the review, also next to a feature that is off', async () => {
        const { app, id } = await installed('v2');
        const before = await tree.files();

        await expect(getFeatureInfo(app, id, [UNKNOWN_FEATURE])).rejects.toThrow(`This app delivers no feature "${UNKNOWN_FEATURE}"`);
        await expect(getFeatureInfo(app, id, [UNKNOWN_FEATURE, BILLING])).rejects.toThrow(`This app delivers no feature "${UNKNOWN_FEATURE}"`);
        await expect(getFeatureInfo(app, id, [HIDS.invoiceNo])).rejects.toThrow('is not the hid of a feature');

        expect(await tree.files()).toEqual(before);
    });

    it('refuses a selection that clashes with this instance, before any write', async () => {
        const { app, id } = await installed('v2');
        // A field of this instance holds billing's name under another hid.
        await tree.seed({
            [`${BUNDLE_FOLDER}/fields/invoiceNo.field.yml`]: yaml.dump({
                _hid: NAMESAKE_FIELD, type: 'field', bundle: SAFETY, fieldType: 'string', name: 'invoiceNo', label: 'Invoice number',
            }),
        });
        const before = await tree.files();

        await expect(activateFeatures(app, id, [BILLING])).rejects.toThrow(NAMESAKE_FIELD);

        expect(await tree.files()).toEqual(before);
    });

    // Billing requires tracking, whose yml lies marked deleted: a choice of billing cannot switch
    // tracking on, so it is refused with the path, at the review and at the run.
    it('refuses billing, which requires tracking, while tracking lies marked deleted, before any write', async () => {
        const { app, id } = await installed('v2');
        const trackingYml = (await tree.files()).get(TRACKING_YML);
        if (trackingYml === undefined) {
            throw new Error('tracking was not delivered');
        }
        await tree.seed({ [TRACKING_YML]: yaml.dump({ ...yaml.load(trackingYml) as Record<string, unknown>, deleted: true }) });
        const before = await tree.files();
        const record = recordOf(app, id);
        const line = `feature "billing" needs feature "Tracking", which lies marked deleted in ${TRACKING_YML} — remove the file or the flag first`;

        // The whole message: that line and no other.
        await expect(getFeatureInfo(app, id, [BILLING])).rejects.toThrow(new Error(`The app cannot be delivered as asked:\n- ${line}`));
        await expect(activateFeatures(app, id, [BILLING])).rejects.toThrow(new Error(`The app cannot be delivered as asked:\n- ${line}`));

        expect(await tree.files()).toEqual(before);
        expect(recordOf(app, id)).toEqual(record);
        expect(migrated).toEqual([]);
    });

    it('passes the choice of the update review on through AppService', async () => {
        const { app, id } = await installed('v1');
        packageFeatureImage(getRuntime(), 'v2', { featureMigrations: true });
        registerOnCandidate(getRuntime(), app, featurePackage('v2').version, { bundle: SAFETY });

        const chosen = await app.getUpdateInfo(id, [BILLING]);

        expect(unitsOf(chosen.features)).toEqual({ tracking: 'installed, selected', billing: 'off, selected', customs: 'off' });
    });

    it('refuses an app that is not installed', async () => {
        packageFeatureImage(getRuntime(), 'v1', { featureMigrations: false });
        const { app, id } = await addApp(getRuntime(), { package: false });

        await expect(getFeatureInfo(app, id)).rejects.toThrow(/not installed/);
        await expect(activateFeatures(app, id, [BILLING])).rejects.toThrow(/not installed/);
    });

    // The review writes nothing, so it takes no lock: it never refuses a run, nor a run it.
    it('runs the activation under the run lock of the app, and the review without it', async () => {
        const { app, id } = await installed('v1');

        await expect(app.exclusively(id, () => app.activateFeatures(id, [BILLING]))).rejects.toThrow(/already running/);
        const review = await app.exclusively(id, () => app.getFeatureInfo(id, [BILLING]));
        expect(unitsOf(review.features)).toMatchObject({ billing: 'off, selected' });
        await expect(Promise.all([app.getFeatureInfo(id, [BILLING]), app.getFeatureInfo(id, [BILLING])])).resolves.toHaveLength(2);
        await expect(app.activateFeatures(id, [BILLING])).resolves.toEqual({ activated: [BILLING] });
    });

    // An open page watches the activation as it watches an install or an update.
    it('writes the live document of the app: the steps validation and configuration, the operations, and done at the end', async () => {
        const { app, id } = await installed('v2');

        const marked = await stepsMarkedBy(() => activateFeatures(app, id, [BILLING]));

        const run = AppInstallDocumentService.getInstance().getRun(id);
        // The labels of the install, which have their translations.
        expect(ACTIVATION_STEPS).toEqual(INSTALL_STEPS.filter((step) => step.key === 'validation' || step.key === 'configuration'));
        expect(marked).toEqual(['validation running', 'validation done', 'configuration running', 'configuration done']);
        expect({ appName: run?.appName, status: run?.status, error: run?.error }).toEqual({ appName: app.requireAppById(id).name, status: 'done', error: undefined });
        expect(stepsOf(id)).toEqual(['validation done', 'configuration done']);
        expect(run?.operations.done).toBeGreaterThan(0);
        expect(run?.operations.failed).toBe(0);
        expect(run?.log.map((entry) => entry.message)).toContain('ensureFeature billing');
    });

    it('ends the live document as failed when applying the selection breaks, with the reason at the step configuration', async () => {
        const { app, id } = await installed('v2');

        const refusal = await activateFeatures(app, id, [BILLING], breakAfter('ensureFeature', 'billing')).then(() => undefined, (error: unknown) => error);

        expect(refusal).toBeInstanceOf(Error);
        const message = refusal instanceof Error ? refusal.message : '';
        const run = AppInstallDocumentService.getInstance().getRun(id);
        expect({ status: run?.status, error: run?.error, steps: stepsOf(id) }).toEqual({ status: 'failed', error: message, steps: ['validation done', 'configuration failed'] });
        expect(run?.steps.find((step) => step.key === 'configuration')?.error).toBe(message);
    });

    // The checks before the plan only refuse, as those of an install do. The request answers them,
    // and the last run of the app stays as it was.
    it('starts no live document for a refusal before the plan: the run lock and the consent', async () => {
        const { app, id } = await installed('v1');
        const live = AppInstallDocumentService.getInstance();
        const last = live.getRun(id);
        expect(last).toBeDefined();

        await expect(app.exclusively(id, () => app.activateFeatures(id, [BILLING]))).rejects.toThrow(/already running/);
        packageFeatureImage(getRuntime(), 'v2', { featureMigrations: true });
        await expect(activateFeatures(app, id, [BILLING])).rejects.toThrow(/update first/);

        expect(live.getRun(id)).toBe(last);
    });

    // A problem of the plan is refused in the step validation, as an install refuses it.
    it('refuses a problem of the plan in the step validation of the live document, with the same line', async () => {
        const { app, id } = await installed('v1');

        await expect(activateFeatures(app, id, [TRACKING])).rejects.toThrow('The activation switches on no feature');

        const run = AppInstallDocumentService.getInstance().getRun(id);
        expect({ status: run?.status, steps: stepsOf(id) }).toEqual({ status: 'failed', steps: ['validation failed', 'configuration pending'] });
        expect(run?.error).toContain('The activation switches on no feature');
    });
});

describe('the later activation of a feature that needs a feature of another app', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath();
    stubInstallUsers(test);
    const tree = useDeliveryTree('feature-activation-other-app', { test, reloadOnApply: true });

    let tracker: ReturnType<typeof trackerOnlyStub>;
    let restoreMigrations: () => void = () => undefined;

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        tracker = trackerOnlyStub();
        const migrations = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration').mockResolvedValue(null);
        restoreMigrations = () => migrations.mockRestore();
    });

    afterEach(() => {
        restoreMigrations();
        tracker.restore();
    });

    /** X installed with tracking, and A installed without a feature. */
    async function depotInstalled(): Promise<{ app: AppService; xId: string; aId: string }> {
        const pair = await installedPair(getRuntime());
        await pair.app.getInstallInfo(pair.aId, []);
        await pair.app.installApp(pair.aId, { features: [] });
        return pair;
    }

    it('switches on billing of X first, reports its operations, and answers it next to its own features', async () => {
        const { app, xId, aId } = await depotInstalled();
        const x = wholeRecordOf(app, xId);
        const { ran, onOperation } = recordOperations();

        const activation = await activateFeatures(app, aId, [INVOICING], onOperation);

        expect(activation).toEqual({ activated: [INVOICING, LEDGER], alsoActivated: [{ app: xId, features: [BILLING] }] });
        expect(ran.indexOf('ensureFeature billing')).toBeGreaterThanOrEqual(0);
        expect(ran.indexOf('ensureFeature billing')).toBeLessThan(ran.indexOf('ensureFeature invoicing'));
        expect(wholeRecordOf(app, xId)).toEqual(x);
        expect(app.isRunning(xId)).toBe(false);
    });

    it('refuses the activation while X runs, before any write, and leaves X to its run', async () => {
        const { app, xId, aId } = await depotInstalled();
        const before = await tree.files();
        const records = [recordOfApp(app, xId), recordOfApp(app, aId)];
        const held = holdRunLock(app, xId);
        try {
            await expect(app.activateFeatures(aId, [INVOICING])).rejects.toThrow(new Error(
                'The app cannot be delivered as asked:\n- "Safety net" is busy: another run of it is in flight — try again when it is done',
            ));
            expect(app.isRunning(xId)).toBe(true);
        } finally {
            await held.release();
        }

        expect(await tree.files()).toEqual(before);
        expect([recordOfApp(app, xId), recordOfApp(app, aId)]).toEqual(records);
        expect(app.isRunning(xId)).toBe(false);
    });

    // Invoicing is adopted, as its menu lies live without its yml, and it needs billing of X.
    // Ledger, which is chosen, needs nothing of X. Busy is transient, so it does not leave invoicing
    // off: while X runs, the activation of ledger is refused before any write. Once X is free, the
    // same activation switches billing on in X for invoicing.
    it('refuses the activation while X runs when only an adopted feature needs X, before any write', async () => {
        const { app, xId, aId } = await depotInstalled();
        const menu = dependentPackage('a1').configurations.find((document) => document._hid === DEPOT_HIDS.invoicingMenu);
        if (menu === undefined) {
            throw new Error('the package ships no menu of invoicing');
        }
        const { feature: _feature, ...stored } = menu;
        await tree.seed({ 'depot/menus/invoicing.menu.yml': yaml.dump(stored) });
        const before = await tree.files();
        const records = [recordOfApp(app, xId), recordOfApp(app, aId)];
        const held = holdRunLock(app, xId);
        try {
            await expect(app.activateFeatures(aId, [LEDGER])).rejects.toThrow(new Error(
                'The app cannot be delivered as asked:\n- "Safety net" is busy: another run of it is in flight — try again when it is done',
            ));
        } finally {
            await held.release();
        }

        expect(await tree.files()).toEqual(before);
        expect([recordOfApp(app, xId), recordOfApp(app, aId)]).toEqual(records);
        const activation = await app.activateFeatures(aId, [LEDGER]);
        expect([[...activation.activated].sort(), activation.alsoActivated]).toEqual([[INVOICING, LEDGER].sort(), [{ app: xId, features: [BILLING] }]]);
    });

    // The sweep moves the tag of an image that changed. Under the part of X it would move the
    // image of a package the run read and applies.
    it('keeps the update sweep off the image of X while the part of X is applied', async () => {
        const { app, aId } = await depotInstalled();
        const runtime = getRuntime();
        // While X is free, a sweep pulls its image: the registry of the fake runtime answers nothing.
        runtime.pulled.length = 0;
        await app.checkAllForUpdates();
        expect(runtime.pulled).toContain(IMAGE);

        const migrations = MigrationService.getInstance();
        const apply = migrations.applyConfigurationOperations.bind(migrations);
        let pulledDuringPart: Array<string> | undefined;
        const sweep = jest.spyOn(migrations, 'applyConfigurationOperations').mockImplementation(async (operations, onOperation) => {
            // The first group that names billing is the part of X: it comes before the activation's own.
            if (pulledDuringPart === undefined && JSON.stringify(operations).includes(BILLING)) {
                runtime.pulled.length = 0;
                await app.checkAllForUpdates();
                pulledDuringPart = [...runtime.pulled];
            }
            return apply(operations, onOperation);
        });
        try {
            await app.activateFeatures(aId, [INVOICING]);
        } finally {
            sweep.mockRestore();
        }

        expect(pulledDuringPart).toEqual([]);
    });

    it('shows the step dependencies right after the validation in the live document of A, with what it switched on in X', async () => {
        const { app, xId, aId } = await depotInstalled();
        const live = AppInstallDocumentService.getInstance();
        const ofX = live.getRun(xId);

        const marked = await stepsMarkedBy(() => activateFeatures(app, aId, [INVOICING]));

        expect(marked).toEqual(['validation running', 'validation done', 'dependencies running', 'dependencies done', 'configuration running', 'configuration done']);
        expect({ status: live.getRun(aId)?.status, steps: stepsOf(aId) }).toEqual({ status: 'done', steps: ['validation done', 'dependencies done', 'configuration done'] });
        expect(live.getRun(aId)?.log.map((entry) => entry.message)).toContain('Switched on "billing" of "Safety net"');
        // X's part is reported in the run of A: the last run of X stays as it was.
        expect(live.getRun(xId)).toBe(ofX);
    });

    it('ends the live document of A as failed at the step dependencies when the part of X breaks', async () => {
        const { app, aId } = await depotInstalled();
        const partlyOn = '"Safety net" was switched on only in part: reapply "Safety net", then run this again';

        await expect(activateFeatures(app, aId, [INVOICING], breakAfter('ensureFeature', 'billing'))).rejects.toThrow(partlyOn);

        const run = AppInstallDocumentService.getInstance().getRun(aId);
        expect({ status: run?.status, error: run?.error, steps: stepsOf(aId) }).toEqual({
            status: 'failed', error: partlyOn, steps: ['validation done', 'dependencies failed', 'configuration pending'],
        });
    });
});
