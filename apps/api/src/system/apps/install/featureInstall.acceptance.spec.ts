import { jest } from '@jest/globals';
import type { IAppMigration, IAppReviewData, IAppReviewFeature } from 'herp-types';
import {
    addApp, breakInstallRunAfter, isolateAppService, packageFeatureImage, packageImage, registerOnCandidate, setupApps, stubInstallUsers,
    trackerOnlyStub, useAppDataPath, useFakeRuntime,
} from '../../../../test/appsHarness.js';
import { fixtureHid } from '../../../../test/configTree/configTree.js';
import { breakAfter, useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { BILLING, HIDS, SAFETY, TRACKING, featurePackage, masterdataSeed, type FixtureVersion } from '../../../../test/delivery/featurePackage.js';
import * as yaml from 'js-yaml';
import MigrationService from '../../migrations/MigrationService.js';
import type AppService from '../AppService.js';
import { appMigrationKey } from '../configuration/applyAppMigrations.js';
import { activateFeatures } from '../configuration/activateFeatures.js';
import { performInstall } from './performInstall.js';

/**
 * @file The acceptance specs of an app with features at AppService level: the choice of features
 * on the way through install, update, reconcile, reapply and the later activation, with an image of
 * the versioned feature package (appsHarness.packageFeatureImage) on the tree of the delivery
 * harness, a real executor and a stub of the migration tracker alone (trackerOnlyStub). The function
 * level of the same scenarios is configuration/featureDelivery.acceptance.spec.ts.
 *
 * Every test keeps at least one unit off, so it shows what a run leaves out. The tests cover:
 * - the run call sites: install with and without options.features, the refused choice, the
 *   reconcile, the half-applied install, the reapply, and the configuration of an update;
 * - the migrations of a feature: the migrations an update runs, the migrations of a feature an
 *   update adopts as already there (its whole objects lie on the instance without its yml), and
 *   the retry after a half-applied update;
 * - the review answers: the features and changes of the install and update reviews, the install
 *   review with a choice passed through AppService;
 * - the choice at an update, which only switches on, and the later activation of a feature.
 * Further tests pin the migrations of a feature marked deleted whose objects lie live, and an update
 * whose feature migration renames a key of a feature whose objects did not all arrive (an
 * activation that stopped after its yml, or a feature adopted through part of its objects): it goes
 * through like one after an unbroken activation, while a feature with all its objects still fails
 * on a missing target.
 * The last block pins one disk scan of the feature ymls per run: install, update, reapply and
 * activation each plan once. Every image holds the whole package, the migrations of the features
 * included, so a test also shows that a migration of a unit that is off never runs. The candidate
 * container of an update reports the bundle the manifest of the feature image names
 * (registerOnCandidate with `{ bundle }`).
 */

const APP_NAME = 'shipping-svc';
const BUNDLE_FOLDER = 'safety';
const TRACKING_FOLDER = `${BUNDLE_FOLDER}/features/tracking`;
const BILLING_FOLDER = `${BUNDLE_FOLDER}/features/billing`;
const CUSTOMS_FOLDER = `${BUNDLE_FOLDER}/features/customs`;
/** A Feature hid this package delivers no feature of: the namesake of tracking in another bundle. */
const UNKNOWN_FEATURE = fixtureHid('Feature', 'featureNamesake');

/** Every feature of a review as `<state>` or `<state>, selected`, by its name. */
function unitsOf(features: ReadonlyArray<IAppReviewFeature> | undefined): Record<string, string> {
    return Object.fromEntries((features ?? []).map((feature) => [feature.name, feature.selected ? `${feature.state}, selected` : feature.state]));
}

/** The shipped migration of a version with this label. */
function migrationOf(version: FixtureVersion, label: string): IAppMigration {
    const found = featurePackage(version).migrations.find((migration) => migration.label === label);
    if (!found) {
        throw new Error(`${version} ships no migration "${label}"`);
    }
    return found;
}

describe('installing and updating an app with features (acceptance, AppService level)', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath({ updateConfirmTimeoutMs: 3000 });
    stubInstallUsers(test);
    const tree = useDeliveryTree('feature-install', { test });

    let tracker: ReturnType<typeof trackerOnlyStub>;
    /** The labels of the app migrations that ran, in their order. */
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

    /** Add the app with an image of a version of the package. */
    async function added(version: FixtureVersion): Promise<{ app: AppService; id: string }> {
        packageFeatureImage(getRuntime(), version);
        return addApp(getRuntime(), { package: false });
    }

    /** Add the app and install it the way an operator does: review, then install. */
    async function installed(version: FixtureVersion, features?: Array<string>): Promise<{ app: AppService; id: string }> {
        const { app, id } = await added(version);
        await app.getInstallInfo(id);
        await app.installApp(id, features === undefined ? undefined : { features });
        return { app, id };
    }

    /** Put a newer version into the image and play its candidate container coming up. */
    function newVersion(app: AppService, version: FixtureVersion): void {
        packageFeatureImage(getRuntime(), version);
        // The candidate reports the bundle of the feature image's manifest.
        registerOnCandidate(getRuntime(), app, featurePackage(version).version, { bundle: SAFETY });
    }

    /** The paths of the tree below a folder, sorted. */
    async function filesBelow(folder: string): Promise<Array<string>> {
        return [...(await tree.files()).keys()].filter((path) => path.startsWith(`${folder}/`));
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

    describe('install', () => {
        it('without a choice installs the core and tracking, which is on by default, and nothing of billing', async () => {
            const { app, id } = await installed('v1');

            expect(app.getAppById(id)?.values.installed).toBe(true);
            expect(await filesBelow(TRACKING_FOLDER)).toContain(`${TRACKING_FOLDER}/tracking.feature.yml`);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([]);
        });

        it('with options.features [] installs the core alone', async () => {
            const { app, id } = await installed('v1', []);

            expect(app.getAppById(id)?.values.installed).toBe(true);
            expect(await filesBelow(`${BUNDLE_FOLDER}/features`)).toEqual([]);
            expect((await tree.files()).has(`${BUNDLE_FOLDER}/menus/orders.menu.yml`)).toBe(true);
        });

        it('refuses a choice naming a feature the package does not deliver, before the first write', async () => {
            const { app, id } = await added('v1');
            await app.getInstallInfo(id);
            const before = await tree.files();

            await expect(app.installApp(id, { features: [UNKNOWN_FEATURE] })).rejects.toThrow(`This app delivers no feature "${UNKNOWN_FEATURE}"`);

            expect(await tree.files()).toEqual(before);
            expect(app.getAppById(id)?.values.installed).not.toBe(true);
        });

        // The review answers for a choice, and AppService.getInstallInfo passes the choice on.
        it('reviews the features with their state, lists only the selected units, and keeps the consent the same for every choice', async () => {
            const { app, id } = await added('v1');
            const withDefault = await app.getInstallInfo(id);
            const consent = String(app.getAppById(id)?.values.installationChecksum);
            const coreOnly = await app.getInstallInfo(id, []);

            expect(unitsOf(withDefault.features)).toEqual({ tracking: 'off, selected', billing: 'off' });
            expect((withDefault.changes ?? []).map((change) => change.hid)).not.toContain(HIDS.billingMenu);
            expect((withDefault.changes ?? []).map((change) => change.hid)).toContain(HIDS.trackingMenu);
            expect(unitsOf(coreOnly.features)).toEqual({ tracking: 'off', billing: 'off' });
            expect((coreOnly.changes ?? []).map((change) => change.hid)).not.toContain(HIDS.trackingMenu);
            expect(String(app.getAppById(id)?.values.installationChecksum)).toBe(consent);
        });

        // A reconcile mirrors a run of the source: no choice, no default.
        it('as a reconcile on a fresh host leaves tracking off, though it is on by default', async () => {
            const { app, id } = await added('v1');
            await app.getInstallInfo(id);
            const record = app.getAppById(id);
            if (!record) {
                throw new Error('the app was not added');
            }
            record.values.installed = true;
            record.values.installedVersion = featurePackage('v1').version;

            await app.exclusively(id, () => performInstall(app, id, true));

            expect(await filesBelow(`${BUNDLE_FOLDER}/features`)).toEqual([]);
            expect((await tree.files()).has(`${BUNDLE_FOLDER}/menus/orders.menu.yml`)).toBe(true);
        });

        it('broken right after tracking\'s yml, then installed again, ends with tracking fixed on and billing off', async () => {
            const { app, id } = await added('v1');
            await app.getInstallInfo(id);
            const broken = breakInstallRunAfter('ensureFeature', 'tracking');
            try {
                await expect(app.installApp(id)).rejects.toThrow();
            } finally {
                broken.restore();
            }
            expect(app.getAppById(id)?.values.installed).not.toBe(true);
            expect((await tree.files()).has(`${TRACKING_FOLDER}/tracking.feature.yml`)).toBe(true);

            await app.installApp(id, { features: [] });

            expect(app.getAppById(id)?.values.installed).toBe(true);
            expect(await filesBelow(TRACKING_FOLDER)).toContain(`${TRACKING_FOLDER}/fields/trackingCode.field.yml`);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([]);
        });

        it('reapplied, writes nothing and still leaves billing out', async () => {
            const { app, id } = await installed('v1');
            const before = await tree.files();

            await expect(app.reapplyConfiguration(id)).resolves.toEqual({ reapplied: true });

            expect(await tree.files()).toEqual(before);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([]);
        });
    });

    describe('update to v2, which adds customs', () => {
        it('writes nothing of customs or billing', async () => {
            const { app, id } = await installed('v1');
            newVersion(app, 'v2');
            await app.getUpdateInfo(id);

            await app.updateApp(id);

            expect(app.getAppById(id)?.values.installedVersion).toBe('1.2.0');
            expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([]);
            expect(await filesBelow(TRACKING_FOLDER)).toContain(`${TRACKING_FOLDER}/tracking.feature.yml`);
        });

        it('runs the 1.2.0 migrations of the core and tracking, and marks those of billing and customs as skipped', async () => {
            const { app, id } = await installed('v1');
            newVersion(app, 'v2');
            await app.getUpdateInfo(id);

            await app.updateApp(id);

            expect(migrated).toEqual(['core 1.2.0', 'tracking 1.2.0']);
            expect([...tracker.applied]).toEqual(expect.arrayContaining([
                appMigrationKey(APP_NAME, migrationOf('v2', 'billing 1.2.0')),
                appMigrationKey(APP_NAME, migrationOf('v2', 'customs 1.2.0')),
            ]));
        });

        // Billing's whole objects lie on the instance without its yml, so the update adopts billing
        // as already there. Its objects have the old shape and need the migrations of the update.
        it('runs the migrations of a feature adopted as already there', async () => {
            const { app, id } = await installed('v1');
            await seedBillingObjects();
            newVersion(app, 'v2');
            await app.getUpdateInfo(id);

            await app.updateApp(id);

            expect(migrated).toEqual(['core 1.2.0', 'tracking 1.2.0', 'billing 1.2.0']);
            expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
        });

        it('reviews customs and billing as off, and lists the migrations the update runs', async () => {
            const { app, id } = await installed('v1');
            newVersion(app, 'v2');

            const info: IAppReviewData = await app.getUpdateInfo(id);

            // A feature that is not installed is 'off', also when it is new.
            expect(unitsOf(info.features)).toEqual({ tracking: 'installed, selected', billing: 'off', customs: 'off' });
            expect((info.migrations ?? []).map((migration) => migration.label)).toEqual(['core 1.2.0', 'tracking 1.2.0']);
            expect((info.changes ?? []).map((change) => change.hid)).not.toContain(HIDS.customsMenu);
            expect((info.changes ?? []).map((change) => change.hid)).not.toContain(HIDS.billingMenu);
        });

        // A feature chosen now runs no migration, like on a first install.
        it('with a choice of billing delivers billing and runs none of its migrations', async () => {
            const { app, id } = await installed('v1');
            newVersion(app, 'v2');
            await app.getUpdateInfo(id);

            await app.updateApp(id, { features: [BILLING] });

            expect(migrated).toEqual(['core 1.2.0', 'tracking 1.2.0']);
            expect(await filesBelow(BILLING_FOLDER)).toContain(`${BILLING_FOLDER}/billing.feature.yml`);
            expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
        });

        // Attempt 1 marks billing's migration as skipped, writes billing's
        // yml and breaks. The retry finds billing installed and still never runs its migration.
        it('a half-applied update with a choice of billing never runs billing\'s migration, also not on the retry', async () => {
            const { app, id } = await installed('v1');
            newVersion(app, 'v2');
            await app.getUpdateInfo(id);
            const broken = breakInstallRunAfter('ensureFeature', 'billing');
            try {
                await expect(app.updateApp(id, { features: [BILLING] })).rejects.toThrow();
            } finally {
                broken.restore();
            }
            expect((await tree.files()).has(`${BILLING_FOLDER}/billing.feature.yml`)).toBe(true);

            await app.updateApp(id);

            expect(migrated.filter((label) => label === 'billing 1.2.0')).toEqual([]);
            expect(app.getAppById(id)?.values.installedVersion).toBe('1.2.0');
            expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
        });

        // A feature whose yml lies marked deleted is not delivered, but its live objects still get the
        // migrations of the range: nothing replays them once the flag goes.
        it('runs and lists the migrations of a feature marked deleted whose objects lie live, and delivers nothing of it', async () => {
            const { app, id } = await installed('v1');
            const trackingYml = `${TRACKING_FOLDER}/tracking.feature.yml`;
            const stored = yaml.load((await tree.files()).get(trackingYml) ?? '') as Record<string, unknown>;
            await tree.seed({ [trackingYml]: yaml.dump({ ...stored, deleted: true }) });
            newVersion(app, 'v2');

            const info = await app.getUpdateInfo(id);
            await app.updateApp(id);

            expect(unitsOf(info.features)).toEqual({ tracking: 'markedDeleted', billing: 'off', customs: 'off' });
            expect((info.migrations ?? []).map((migration) => migration.label)).toEqual(['core 1.2.0', 'tracking 1.2.0']);
            expect(migrated).toEqual(['core 1.2.0', 'tracking 1.2.0']);
            expect(yaml.load((await tree.files()).get(trackingYml) ?? '')).toMatchObject({ deleted: true });
        });
    });

    // An update whose feature migration renames the key of billing's field in the core entity order, while
    // billing's objects did not all arrive: an activation stopped after billing's yml, or the update
    // adopted billing as already there through its menu alone. The migrations change the tree for real. A missing target of
    // billing's migration is skipped, the delivery brings billing's objects in their new shape, and
    // the update ends like one after an unbroken activation.
    describe('a feature migration whose objects did not all arrive', () => {
        /**
         * The package with billing's field docked into order, and billing 1.2.0 renaming that key
         * from `from` to invoiceNo. The v1 dock files the field under the key invoiceRef, so the
         * rename ends on the name the field carries in every version: renameField names the field
         * as its new key.
         */
        function renamingImage(version: FixtureVersion, from = 'invoiceRef'): void {
            const shipped = featurePackage(version);
            const key = version === 'v1' ? 'invoiceRef' : 'invoiceNo';
            const dock = { _hid: HIDS.order, type: 'entity', bundle: SAFETY, feature: BILLING, name: 'order', fields: { [key]: HIDS.invoiceNo } };
            const migrations = shipped.folders.migrations.map((file, index) => {
                const migration = shipped.migrations[index];
                return migration.label !== 'billing 1.2.0' ? file : {
                    name: file.name,
                    content: yaml.dump({ ...migration, operations: [{ action: 'renameField', params: { entity: 'order', bundle: 'safety', from, to: 'invoiceNo' } }] }),
                };
            });
            packageImage(getRuntime(), { bundle: SAFETY, version: shipped.version }, {
                config: [...shipped.folders.config, { name: 'features/billing/docks/order.entity.yml', content: yaml.dump(dock) }],
                migrations,
            });
        }

        /**
         * Install v1 of the renaming package. From now on each migration runs its operations on the
         * configuration tree for real (the tracker of this harness stays a stub). The registries are
         * reloaded after each run that went through, as a running instance does it.
         */
        async function installedRenaming(): Promise<{ app: AppService; id: string }> {
            restoreMigrations();
            const configured = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration').mockImplementation(async (_bundle, _source, label, operations) => {
                migrated.push(label);
                await MigrationService.getInstance().applyConfigurationOperations(operations);
                return null;
            });
            restoreMigrations = () => configured.mockRestore();
            renamingImage('v1');
            const { app, id } = await addApp(getRuntime(), { package: false });
            await app.getInstallInfo(id);
            await app.installApp(id);
            await tree.reload();
            return { app, id };
        }

        /** Put v2 of the renaming package into the image and play its candidate coming up. */
        function newRenamingVersion(app: AppService, from?: string): void {
            renamingImage('v2', from);
            registerOnCandidate(getRuntime(), app, featurePackage('v2').version, { bundle: SAFETY });
        }

        /** The name of billing's field document in the tree. */
        async function invoiceFieldName(): Promise<unknown> {
            for (const content of (await tree.files()).values()) {
                const stored = yaml.load(content) as { _hid?: string; type?: string; name?: unknown } | undefined;
                if (stored?._hid === HIDS.invoiceNo && stored.type === 'field') {
                    return stored.name;
                }
            }
            return undefined;
        }

        /** The fields of the core entity order in the tree. */
        async function orderFields(): Promise<Record<string, string>> {
            const stored = yaml.load((await tree.files()).get(`${BUNDLE_FOLDER}/entities/order.entity.yml`) ?? '') as { fields?: Record<string, string> };
            return stored.fields ?? {};
        }

        it('after an unbroken activation, renames billing\'s key in order', async () => {
            const { app, id } = await installedRenaming();
            await app.activateFeatures(id, [BILLING]);
            await tree.reload();
            expect(await orderFields()).toMatchObject({ invoiceRef: HIDS.invoiceNo });
            newRenamingVersion(app);
            await app.getUpdateInfo(id);

            await app.updateApp(id);

            expect(app.getAppById(id)?.values.installedVersion).toBe('1.2.0');
            expect(await orderFields()).toEqual({ note: HIDS.note, trackingCode: HIDS.trackingCode, invoiceNo: HIDS.invoiceNo });
            expect(await invoiceFieldName()).toBe('invoiceNo');
        });

        it('after an activation that stopped after billing\'s yml, goes through and ends the same', async () => {
            const { app, id } = await installedRenaming();
            await expect(activateFeatures(app, id, [BILLING], breakAfter('ensureFeature', 'billing'))).rejects.toThrow(/broken on purpose/);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([`${BILLING_FOLDER}/billing.feature.yml`]);
            newRenamingVersion(app);
            const info = await app.getUpdateInfo(id);
            expect((info.migrations ?? []).map((migration) => migration.label)).toEqual(['core 1.2.0', 'tracking 1.2.0', 'billing 1.2.0']);

            await app.updateApp(id);

            expect(app.getAppById(id)?.values.installedVersion).toBe('1.2.0');
            expect(await orderFields()).toEqual({ note: HIDS.note, trackingCode: HIDS.trackingCode, invoiceNo: HIDS.invoiceNo });
            expect(await invoiceFieldName()).toBe('invoiceNo');
            expect(await filesBelow(BILLING_FOLDER)).toEqual(expect.arrayContaining([
                `${BILLING_FOLDER}/fields/invoiceNo.field.yml`, `${BILLING_FOLDER}/menus/billing.menu.yml`,
            ]));
        });

        it('after billing was adopted as already there through its menu alone, goes through and ends the same', async () => {
            const { app, id } = await installedRenaming();
            const menu = featurePackage('v2').configurations.find((document) => document._hid === HIDS.billingMenu);
            if (menu === undefined) {
                throw new Error('the package ships no menu of billing');
            }
            const { feature: _feature, ...plain } = menu;
            await tree.seed({ [`${BUNDLE_FOLDER}/menus/billing.menu.yml`]: yaml.dump(plain) });
            newRenamingVersion(app);
            const info = await app.getUpdateInfo(id);
            expect(unitsOf(info.features)).toEqual({ tracking: 'installed, selected', billing: 'alreadyThere, selected', customs: 'off' });

            await app.updateApp(id);

            expect(app.getAppById(id)?.values.installedVersion).toBe('1.2.0');
            expect(await orderFields()).toEqual({ note: HIDS.note, trackingCode: HIDS.trackingCode, invoiceNo: HIDS.invoiceNo });
            expect(await invoiceFieldName()).toBe('invoiceNo');
        });

        it('still fails when billing has all its objects and its migration names a field order does not have', async () => {
            const { app, id } = await installedRenaming();
            await app.activateFeatures(id, [BILLING]);
            await tree.reload();
            newRenamingVersion(app, 'invoiceRefTypo');
            await app.getUpdateInfo(id);

            await expect(app.updateApp(id)).rejects.toThrow(/Field "invoiceRefTypo" not found on entity "order"/);

            expect(app.getAppById(id)?.values.installedVersion).toBe('1.1.0');
        });
    });

    describe('the later activation', () => {
        // Billing ships the migrations 1.1.0 and 1.2.0: neither runs nor is marked.
        it('delivers billing, runs and marks no migration, and leaves the record and the consent as they were', async () => {
            const { app, id } = await installed('v2');
            const record = { ...app.getAppById(id)?.values };
            const marked = [...tracker.applied];

            await app.activateFeatures(id, [BILLING]);

            expect(await filesBelow(BILLING_FOLDER)).toContain(`${BILLING_FOLDER}/billing.feature.yml`);
            expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
            expect(migrated).toEqual([]);
            expect([...tracker.applied]).toEqual(marked);
            expect(app.getAppById(id)?.values.installedVersion).toBe(record.installedVersion);
            expect(app.getAppById(id)?.values.installationChecksum).toBe(record.installationChecksum);
        });

        it('is refused before any write when a newer version waits, with the hint to update first', async () => {
            const { app, id } = await installed('v1');
            packageFeatureImage(getRuntime(), 'v2');
            const before = await tree.files();

            await expect(app.activateFeatures(id, [BILLING])).rejects.toThrow(/update first/);

            expect(await tree.files()).toEqual(before);
        });

        it('is refused when it switches on no feature', async () => {
            const { app, id } = await installed('v1');
            const before = await tree.files();

            await expect(app.activateFeatures(id, [TRACKING])).rejects.toThrow('The activation switches on no feature');

            expect(await tree.files()).toEqual(before);
        });
    });

    // A run plans once: it reads the feature ymls of the tree from the disk once, after its checks.
    describe('one disk scan of the feature ymls per run', () => {
        /** How often the run reads the feature ymls of the tree. */
        async function scansOf(run: () => Promise<unknown>): Promise<number> {
            const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree');
            try {
                await run();
                return scan.mock.calls.length;
            } finally {
                scan.mockRestore();
            }
        }

        it('at an install', async () => {
            const { app, id } = await added('v1');
            await app.getInstallInfo(id);

            expect(await scansOf(() => app.installApp(id))).toBe(1);
        });

        it('at an update', async () => {
            const { app, id } = await installed('v1');
            newVersion(app, 'v2');
            await app.getUpdateInfo(id);

            expect(await scansOf(() => app.updateApp(id, { features: [BILLING] }))).toBe(1);
        });

        it('at a reapply', async () => {
            const { app, id } = await installed('v1');

            expect(await scansOf(() => app.reapplyConfiguration(id))).toBe(1);
        });

        it('at an activation', async () => {
            const { app, id } = await installed('v1');

            expect(await scansOf(() => app.activateFeatures(id, [BILLING]))).toBe(1);
        });
    });
});
