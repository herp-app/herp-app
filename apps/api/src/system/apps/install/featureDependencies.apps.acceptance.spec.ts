import { jest } from '@jest/globals';
import * as yaml from 'js-yaml';
import type { IAppReviewData, IAppReviewFeature } from 'herp-types';
import {
    DEPOT_IMAGE, DEPOT_NAME, IMAGE, addApp, breakInstallRunAfter, holdRunLock, installedPair, isolateAppService, packageDependentImage, packageImage, packageSafetyImage,
    recordInstalled, recordOf, registerOnCandidate, setupApps, stubInstallUsers, trackerOnlyStub, useAppDataPath, useFakeRuntime, watchAppStates, wholeRecordOf,
} from '../../../../test/appsHarness.js';
import { CUSTOMS_DESK, DEPOT, DEPOT_APP_HID, DEPOT_HIDS, INVOICING, LEDGER, SHARER_APP_HID, dependentPackage } from '../../../../test/delivery/dependentPackage.js';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { BILLING, HIDS, MASTERDATA, SAFETY, TRACKING, featurePackage, masterdataSeed, withRequires } from '../../../../test/delivery/featurePackage.js';
import MigrationService from '../../migrations/MigrationService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import AppError from '../AppError.js';
import type AppService from '../AppService.js';
import AppInstallDocumentService from '../live/AppInstallDocument.js';
import type { ServiceConfiguration } from '../configuration/appConfigurationGroups.js';
import { installationChecksum } from '../package/consent.js';
import { performUpdate } from '../update/performUpdate.js';
import { performInstall } from './performInstall.js';

/**
 * @file The acceptance specs of the dependencies of features at AppService level: two apps that
 * build on each other, with their installs, activations, updates, reapplies and reconciles. The
 * safety app (X) delivers the versioned feature package (test/delivery/featurePackage.ts) under the
 * label "Safety net". The depot app (A) delivers the dependent package (test/delivery/dependentPackage.ts):
 * its core requires the core of safety, its feature invoicing requires billing of safety and its
 * own ledger, and its feature customsDesk requires customs of safety. Both live on one delivery
 * tree that reloads after every apply (reloadOnApply), with the masterdata seed, a real executor
 * and a stub of the migration tracker.
 *
 * A feature of X that A needs and X has off is switched on by A's run: the review lists it under
 * alsoActivates, the run applies X's part first, under X's run lock, lets go of that lock before
 * A's own part, and leaves every value of X's record as it was. A test of a refusal checks the exact
 * lines, at the review and at the run, and that nothing changed: the tree byte-equal, the records
 * of X and A, A's consent not armed by the refused review, the marked migrations and the
 * migrations that ran. A refused run leaves X unlocked. A candidate the run does not choose is
 * unlocked while X's part runs. A package of X that cannot be read is no failure of the service:
 * it refuses as bad data with a line naming X. The reviews of an install, an activation and an
 * update answer the activations of X and the requirements of A's core alike. An update holds X's
 * lock while X's part runs. While X is busy, an install or an update of A that needs X is refused
 * before any write, also for a feature of A on by itself (on by default, or already there): busy
 * is transient, try again. A need on X that cannot be met for good (its package no longer matches
 * its consent, say) leaves such a feature off, and the update still runs its migrations. A refused
 * update plan is refused at the run too.
 *
 * The strict reference check lets a unit point at or dock into only its own unit, what it requires
 * and the system. It refuses an install, an update and an activation. A reapply and a reconcile of
 * a package that was consented before go on and write the line as a warning, the line of a
 * migration target too, and only once every check of their validation has passed.
 */

/** The lines of the model, as these tests meet them. */
const LINES = {
    safetyNotInstalled: 'feature "invoicing" needs feature "Billing" of "safety", which is not installed, and no installed app delivers bundle "safety" — '
        + 'there is no package to switch it on from — install "Safety net" first',
    depotCoreMissingSafety: `the core of "depot" needs "Safety net" (${SAFETY}), which this instance does not have — install "Safety net" first`,
    invoicingMissingSafety: `feature "invoicing" needs "Billing" (${SAFETY}), which this instance does not have — install "Billing" first`,
    packageChanged: 'feature "invoicing" needs feature "Billing" of app "Safety net", whose package no longer matches what was installed — update "Safety net" first (version 1.2.0 is waiting)',
    packageChangedForLedger: 'feature "ledger" needs feature "Billing" of app "Safety net", whose package no longer matches what was installed — update "Safety net" first (version 1.2.0 is waiting)',
    customsNotDelivered: 'feature "customsDesk" needs feature "Customs" of app "Safety net", which version 1.1.0 of "Safety net" does not deliver — update "Safety net" first',
    twoAppsDeliverBilling: 'feature "invoicing" needs feature "Billing" of "safety", which both "Safety net" and "Sharer" deliver — one feature has one app',
    reapplyLeavesOtherAppOff: 'feature "invoicing" needs feature "Billing" of app "Safety net", which is not installed — a reapply switches on no feature of another app: switch it on in "Safety net" first',
    reconcileLeavesOtherAppOff: 'feature "invoicing" needs feature "Billing" of app "Safety net", which is not installed — a reconcile switches on no feature of another app: switch it on in "Safety net" first',
    cycleAcrossApps: 'the core of "safety" needs itself: the core of "safety" → the core of "depot" → the core of "safety" — units may not need each other in a circle',
    trackingIntoMasterdata: `entity "product" of feature "tracking" docks into the core of "masterdata" (${HIDS.product}), which feature "tracking" does not require — `
        + `add {bundle: ${MASTERDATA}} to its requires`,
    switchedOnInPart: '"Safety net" was switched on only in part: reapply "Safety net", then run this again',
    busy: '"Safety net" is busy: another run of it is in flight — try again when it is done',
    packageUnreadable: 'feature "invoicing" needs feature "Billing" of app "Safety net", whose package cannot be read: the docker daemon does not answer',
    switchedOnBilling: 'Switched on "billing" of "Safety net"',
} as const;

/** What invoicing needs, as a1 states it. */
const NEEDS_BILLING = { bundle: SAFETY, feature: BILLING, label: 'Billing' };
const NEEDS_LEDGER = { bundle: DEPOT, feature: LEDGER, label: 'Ledger' };

/** Every feature of a review as `<state>` or `<state>, selected`, by its name. */
function unitsOf(features: ReadonlyArray<IAppReviewFeature> | undefined): Record<string, string> {
    return Object.fromEntries((features ?? []).map((feature) => [feature.name, feature.selected ? `${feature.state}, selected` : feature.state]));
}

/** The feature of a review by its hid. */
function featureOf(review: IAppReviewData, hid: string): IAppReviewFeature | undefined {
    return review.features?.find((feature) => feature.hid === hid);
}

/** The lines of a refusal: one per problem of a list, else the message. '(not refused)' when it passes. */
async function refusalOf(run: Promise<unknown>): Promise<Array<string>> {
    const error = await run.then(() => undefined, (failure: unknown) => failure);
    if (error === undefined) {
        return ['(not refused)'];
    }
    const message = error instanceof Error ? error.message : String(error);
    return message.includes('\n- ') ? message.split('\n- ').slice(1) : [message];
}

describe('dependencies between installed apps (acceptance, AppService level)', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath({ updateConfirmTimeoutMs: 3000 });
    stubInstallUsers(test);
    const tree = useDeliveryTree('feature-dependencies-apps', { test, reloadOnApply: true });
    const appStates = watchAppStates();

    let tracker: ReturnType<typeof trackerOnlyStub>;
    /** The labels of the app migrations that ran, in their order. */
    let migrated: Array<string>;
    /** The operations the runs reported and the migrations that ran, in one order. */
    let timeline: Array<string>;
    /** The messages of the system log. */
    let systemLog: Array<{ message: string; category: string }>;
    /** The lines the runs wrote to their live documents. */
    let liveLog: Array<string>;
    let restore: Array<() => void> = [];

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        // After the harness swapped MigrationService: the stubs sit on the instance the run uses.
        tracker = trackerOnlyStub();
        migrated = [];
        timeline = [];
        systemLog = [];
        liveLog = [];
        const migrations = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration').mockImplementation(async (_bundle, _source, label) => {
            migrated.push(label);
            timeline.push(`migration ${label}`);
            return null;
        });
        const logged = jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation((options) => {
            const category = options.category ?? 'administration';
            systemLog.push({ message: options.message, category });
            return { id: 'log', message: options.message, category, variant: options.variant, readableOnUi: true, source: options.source, timestamp: '' };
        });
        const live = AppInstallDocumentService.getInstance();
        const writeLine = live.log.bind(live);
        const lines = jest.spyOn(live, 'log').mockImplementation((appHid, message, level) => {
            liveLog.push(message);
            writeLine(appHid, message, level);
        });
        restore = [() => migrations.mockRestore(), () => tracker.restore(), () => logged.mockRestore(), () => lines.mockRestore()];
    });

    afterEach(() => {
        for (const undo of restore) {
            undo();
        }
    });

    /**
     * Records the configuration operations of every run into the timeline, an activation's too, and
     * whether the run lock of an app is held each time X's feature billing is written and when A's
     * own part starts (its bundle depot is written).
     */
    function watchOperations(app: AppService, watched: string): { lockedAtBilling: Array<boolean>; lockedAtDepot: Array<boolean>; restore: () => void } {
        const migrations = MigrationService.getInstance();
        const apply = migrations.applyConfigurationOperations.bind(migrations);
        const lockedAtBilling: Array<boolean> = [];
        const lockedAtDepot: Array<boolean> = [];
        const spy = jest.spyOn(migrations, 'applyConfigurationOperations').mockImplementation((operations, onOperation) => apply(operations, (event) => {
            if (event.status === 'done') {
                timeline.push(`${event.action} ${event.target}`);
                if (event.action === 'ensureFeature' && event.target === 'billing') {
                    lockedAtBilling.push(app.isRunning(watched));
                }
                if (event.action === 'ensureBundle' && event.target === 'depot') {
                    lockedAtDepot.push(app.isRunning(watched));
                }
            }
            onOperation?.(event);
        }));
        return { lockedAtBilling, lockedAtDepot, restore: () => spy.mockRestore() };
    }

    /** What a refused run must leave as it was. */
    async function stateOf(app: AppService, xId: string, aId: string): Promise<Record<string, unknown>> {
        return {
            files: await tree.files(),
            x: recordOf(app, xId),
            a: recordOf(app, aId),
            applied: [...tracker.applied],
            migrated: [...migrated],
        };
    }

    /**
     * A choice of A that is refused with these lines at the review and at the run, before any write.
     * The refused review arms no consent. The run is armed by a review without the choice: the consent
     * is the same for every choice.
     */
    async function expectRefusedChoice(app: AppService, xId: string, aId: string, chosen: Array<string>, lines: ReadonlyArray<string>): Promise<void> {
        const before = await stateOf(app, xId, aId);
        expect(await refusalOf(app.getInstallInfo(aId, chosen))).toEqual(lines);
        expect(await stateOf(app, xId, aId)).toEqual(before);
        expect(recordOf(app, aId).installationChecksum).toBeUndefined();

        await app.getInstallInfo(aId, []);
        const armed = await stateOf(app, xId, aId);
        expect(await refusalOf(app.installApp(aId, { features: chosen }))).toEqual(lines);
        expect(await stateOf(app, xId, aId)).toEqual(armed);
        expect(recordOf(app, aId).installed).toBe(false);
        // The refused run let go of the lock it took on X.
        expect(app.isRunning(xId)).toBe(false);
    }

    /** The paths of the tree below a folder. */
    async function filesBelow(folder: string): Promise<Array<string>> {
        return [...(await tree.files()).keys()].filter((path) => path.startsWith(`${folder}/`));
    }

    /** A installed the way an operator does, with a choice of its features. */
    async function installDepot(app: AppService, aId: string, features: Array<string>): Promise<void> {
        await app.getInstallInfo(aId, features);
        await app.installApp(aId, { features });
    }

    it('installs A, whose core requires the core of X, and writes nothing of X', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        const x = recordOf(app, xId);
        const before = await tree.files();

        const review = await app.getInstallInfo(aId, []);
        await app.installApp(aId, { features: [] });

        expect(review.requirements).toEqual([{ bundle: DEPOT, requires: [{ bundle: SAFETY, label: 'Safety net', state: 'installed' }] }]);
        expect('alsoActivates' in review).toBe(false);
        expect(recordOf(app, aId)).toMatchObject({ installed: true, installedVersion: '1.0.0' });
        expect(recordOf(app, xId)).toEqual(x);
        // Only A's dock of its field into X's order touches a file of X.
        const after = await tree.files();
        const changedOfX = [...after.keys()].filter((path) => !path.startsWith('depot/') && after.get(path) !== before.get(path));
        expect(changedOfX).toEqual(['safety/entities/order.entity.yml']);
    });

    describe('the install of A with invoicing switches on billing of X', () => {
        it('reviews billing of X under alsoActivates, ledger as required by invoicing, writes nothing of X and arms A\'s consent', async () => {
            const { app, xId, aId } = await installedPair(getRuntime());
            const x = recordOf(app, xId);
            const before = await tree.files();

            const review = await app.getInstallInfo(aId, [INVOICING]);

            expect(await tree.files()).toEqual(before);
            expect(recordOf(app, xId)).toEqual(x);
            expect(String(recordOf(app, aId).installationChecksum)).toMatch(/^[0-9a-f]{64}$/);
            expect(unitsOf(review.features)).toEqual({ invoicing: 'off, selected', ledger: 'off, selected', customsDesk: 'off' });
            expect(featureOf(review, LEDGER)?.requiredBy).toEqual([INVOICING]);
            expect(featureOf(review, INVOICING)?.requires).toEqual([
                { ...NEEDS_BILLING, state: 'coActivated', app: xId },
                { ...NEEDS_LEDGER, state: 'activatesAlso' },
            ]);
            const [also, ...more] = review.alsoActivates ?? [];
            expect(more).toEqual([]);
            expect({ app: also?.app, label: also?.label, version: also?.version, neededBy: also?.neededBy })
                .toEqual({ app: xId, label: 'Safety net', version: '1.1.0', neededBy: [INVOICING] });
            expect(unitsOf(also?.features)).toEqual({ tracking: 'installed, selected', billing: 'off, selected' });
            expect(also?.changes).toHaveLength(also?.configurations.length ?? -1);
            const invoiceNo = (also?.configurations ?? []).findIndex((document) => document._hid === HIDS.invoiceNo);
            expect(also?.changes[invoiceNo]).toEqual({ hid: HIDS.invoiceNo, kind: 'create', feature: BILLING });
        });

        it('applies X\'s part first under X\'s run lock, leaves X\'s record as it was, and announces X', async () => {
            const { app, xId, aId } = await installedPair(getRuntime());
            const x = wholeRecordOf(app, xId);
            await app.getInstallInfo(aId, [INVOICING]);
            const announced = appStates().length;
            const watched = watchOperations(app, xId);

            try {
                await app.installApp(aId, { features: [INVOICING] });
            } finally {
                watched.restore();
            }

            expect(recordOf(app, aId)).toMatchObject({ installed: true, installedVersion: '1.0.0' });
            expect(wholeRecordOf(app, xId)).toEqual(x);
            expect(timeline.indexOf('ensureFeature billing')).toBeGreaterThanOrEqual(0);
            expect(timeline.indexOf('ensureFeature billing')).toBeLessThan(timeline.indexOf('ensureBundle depot'));
            // X's lock is held for X's part only: it is let go before A's own part starts.
            expect(watched.lockedAtBilling).toEqual([true]);
            expect(watched.lockedAtDepot).toEqual([false]);
            expect(app.isRunning(xId)).toBe(false);
            expect(await filesBelow('safety/features/billing')).toContain('safety/features/billing/billing.feature.yml');
            expect(await filesBelow('depot/features/invoicing')).toContain('depot/features/invoicing/invoicing.feature.yml');
            expect(appStates().slice(announced)).toEqual([xId, aId]);
            expect(liveLog).toContain(LINES.switchedOnBilling);
            expect(systemLog).toContainEqual({ message: expect.stringContaining(LINES.switchedOnBilling), category: 'administration' });
            // A fresh install runs no migration, and X's part runs none either.
            expect(migrated).toEqual([]);
        });
    });

    it('switches on tracking, then billing of X, then delivers A, when X has neither', async () => {
        const { app, xId, aId } = await installedPair(getRuntime(), { safetyFeatures: [] });

        const review = await app.getInstallInfo(aId, [INVOICING]);
        const also = review.alsoActivates?.[0];
        expect(unitsOf(also?.features)).toEqual({ tracking: 'off, selected', billing: 'off, selected' });
        expect(also?.features.find((feature) => feature.hid === TRACKING)?.requiredBy).toEqual([BILLING]);

        const watched = watchOperations(app, xId);
        try {
            await app.installApp(aId, { features: [INVOICING] });
        } finally {
            watched.restore();
        }

        const tracking = timeline.indexOf('ensureFeature tracking');
        expect(tracking).toBeGreaterThanOrEqual(0);
        expect(tracking).toBeLessThan(timeline.indexOf('ensureFeature billing'));
        expect(timeline.indexOf('ensureFeature billing')).toBeLessThan(timeline.indexOf('ensureBundle depot'));
        expect(recordOf(app, aId).installed).toBe(true);
    });

    it('refuses invoicing while X\'s image holds a newer version: update X first', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        packageSafetyImage(getRuntime(), 'v2');

        await expectRefusedChoice(app, xId, aId, [INVOICING], [LINES.packageChanged]);
    });

    it('refuses customsDesk, whose requirement customs the installed version of X does not deliver', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());

        await expectRefusedChoice(app, xId, aId, [CUSTOMS_DESK], [LINES.customsNotDelivered]);
    });

    // The docker daemon not answering is a 503 of the service. For the install of A it is a line that
    // names X, and the review answers it as bad data.
    it('refuses invoicing as bad data when the package of X cannot be read, naming X', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        const runtime = getRuntime();
        const readFiles = runtime.readFiles.bind(runtime);
        const failing = jest.spyOn(runtime, 'readFiles').mockImplementation(async (image, paths, options) => {
            if (image === IMAGE) {
                throw new AppError('runtimeError', 'the docker daemon does not answer');
            }
            return readFiles(image, paths, options);
        });
        try {
            await expect(app.getInstallInfo(aId, [INVOICING])).rejects.toMatchObject({ status: 'badData' });
            await expectRefusedChoice(app, xId, aId, [INVOICING], [LINES.packageUnreadable]);
        } finally {
            failing.mockRestore();
        }
    });

    describe('X added but not installed', () => {
        it('refuses invoicing with the hint to install X first, when the bundle of X lies in the tree', async () => {
            const safetyBundle = featurePackage('v1').configurations.find((document) => document._hid === SAFETY);
            await tree.seed({ 'safety/safety.bundle.yml': yaml.dump(safetyBundle) });
            packageSafetyImage(getRuntime(), 'v1');
            const { app, id: xId } = await addApp(getRuntime(), { package: false });
            packageDependentImage(getRuntime(), 'a1');
            const { id: aId } = await addApp(getRuntime(), { package: false, image: DEPOT_IMAGE, name: DEPOT_NAME, service: app });

            await expectRefusedChoice(app, xId, aId, [INVOICING], [LINES.safetyNotInstalled]);
        });

        it('refuses the review for the core, and for invoicing too when it is chosen, when the bundle of X is missing', async () => {
            packageSafetyImage(getRuntime(), 'v1');
            const { app, id: xId } = await addApp(getRuntime(), { package: false });
            packageDependentImage(getRuntime(), 'a1');
            const { id: aId } = await addApp(getRuntime(), { package: false, image: DEPOT_IMAGE, name: DEPOT_NAME, service: app });
            const before = await stateOf(app, xId, aId);

            expect(await refusalOf(app.getInstallInfo(aId, []))).toEqual([LINES.depotCoreMissingSafety]);
            expect(await refusalOf(app.getInstallInfo(aId, [INVOICING]))).toEqual([LINES.depotCoreMissingSafety, LINES.invoicingMissingSafety]);
            expect(await stateOf(app, xId, aId)).toEqual(before);
        });
    });

    it('refuses an update of X whose core requires the core of A, which requires the core of X', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await installDepot(app, aId, []);
        packageSafetyImage(getRuntime(), 'v2', { package: { safetyNeedsDepot: true } });
        registerOnCandidate(getRuntime(), app, featurePackage('v2').version, { bundle: SAFETY });
        const before = await stateOf(app, xId, aId);

        expect(await refusalOf(app.getUpdateInfo(xId))).toEqual([LINES.cycleAcrossApps]);
        expect(await stateOf(app, xId, aId)).toEqual(before);
        expect(recordOf(app, xId)).toMatchObject({ installedVersion: '1.1.0', updateChecksum: undefined });

        // The run refuses the plan as well: a consent armed by hand gets it past the review gate.
        const record = app.requireAppById(xId);
        const { data } = await app.readInstallation(record);
        await app.writeApp(record, { updateChecksum: installationChecksum(data, featurePackage('v2').version) });
        const armed = await stateOf(app, xId, aId);
        expect(await refusalOf(app.updateApp(xId))).toEqual([LINES.cycleAcrossApps]);
        expect(await stateOf(app, xId, aId)).toEqual(armed);
    });

    it('refuses the install of A before any write while X is busy, and its review still answers', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await app.getInstallInfo(aId, []);
        const held = holdRunLock(app, xId);
        try {
            const before = await stateOf(app, xId, aId);

            expect(await refusalOf(app.installApp(aId, { features: [INVOICING] }))).toEqual([LINES.busy]);
            expect(await stateOf(app, xId, aId)).toEqual(before);
            expect(app.isRunning(aId)).toBe(false);
            // A review takes no lock.
            expect((await app.getInstallInfo(aId, [INVOICING])).alsoActivates?.map((activation) => activation.app)).toEqual([xId]);
        } finally {
            await held.release();
        }
    });

    // Busy is transient, so it never leaves a feature off: invoicing, on by default here, needs
    // billing of X while X is busy. The install without a choice is refused before any write, and
    // the operator tries again. It does not go on without invoicing.
    it('refuses the install of A without a choice while X is busy, when a feature on by default needs X', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        const shipped = dependentPackage('a1').configurations.map((document) => (document._hid === INVOICING ? { ...document, enabledByDefault: true } : document));
        packageDependentImage(getRuntime(), 'a1', { configurations: shipped });
        const review = await app.getInstallInfo(aId);
        expect(unitsOf(review.features)).toMatchObject({ invoicing: 'off, selected' });
        expect(review.alsoActivates?.map((activation) => activation.app)).toEqual([xId]);

        const held = holdRunLock(app, xId);
        try {
            const before = await stateOf(app, xId, aId);

            expect(await refusalOf(app.installApp(aId))).toEqual([LINES.busy]);
            expect(await stateOf(app, xId, aId)).toEqual(before);
            expect(recordOf(app, aId).installed).toBe(false);
            expect(app.isRunning(aId)).toBe(false);
        } finally {
            await held.release();
        }
        expect(app.isRunning(xId)).toBe(false);
    });

    it('a break inside X\'s part ends A\'s run with the hint to reapply X; a reapply of X repairs it, and A then installs without a second activation', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await app.getInstallInfo(aId, [INVOICING]);
        const broken = breakInstallRunAfter('ensureFeature', 'billing');
        const refused = await refusalOf(app.installApp(aId, { features: [INVOICING] })).finally(() => broken.restore());

        expect(refused).toEqual([LINES.switchedOnInPart]);
        expect(recordOf(app, aId).installed).toBe(false);
        expect(await filesBelow('safety/features/billing')).toEqual(['safety/features/billing/billing.feature.yml']);

        await expect(app.reapplyConfiguration(xId)).resolves.toEqual({ reapplied: true });
        const review = await app.getInstallInfo(aId, [INVOICING]);
        expect('alsoActivates' in review).toBe(false);
        await app.installApp(aId, { features: [INVOICING] });

        expect(recordOf(app, aId).installed).toBe(true);
        expect(await filesBelow('safety/features/billing')).toEqual(expect.arrayContaining(['safety/features/billing/fields/invoiceNo.field.yml']));
    });

    it('an install that switches on a feature of X scans the feature ymls of the tree once', async () => {
        const { app, aId } = await installedPair(getRuntime());
        await app.getInstallInfo(aId, [INVOICING]);
        const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree');
        let scans = -1;
        try {
            await app.installApp(aId, { features: [INVOICING] });
            scans = scan.mock.calls.length;
        } finally {
            scan.mockRestore();
        }

        expect(scans).toBe(1);
    });

    it('the review of a later activation of invoicing lists billing of X under alsoActivates, and writes nothing', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await installDepot(app, aId, []);
        const before = await stateOf(app, xId, aId);

        const review = await app.getFeatureInfo(aId, [INVOICING]);

        expect(review.alsoActivates?.map((activation) => [activation.app, activation.neededBy, unitsOf(activation.features)]))
            .toEqual([[xId, [INVOICING], { tracking: 'installed, selected', billing: 'off, selected' }]]);
        expect(featureOf(review, INVOICING)?.requires?.[0]).toEqual({ ...NEEDS_BILLING, state: 'coActivated', app: xId });
        expect(review.requirements).toEqual([{ bundle: DEPOT, requires: [{ bundle: SAFETY, label: 'Safety net', state: 'installed' }] }]);
        expect(await stateOf(app, xId, aId)).toEqual(before);
    });

    it('a later activation of invoicing switches on billing of X first and answers it, with no migration and no record changed', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await installDepot(app, aId, []);
        const before = await stateOf(app, xId, aId);
        const x = wholeRecordOf(app, xId);

        const review = await app.getFeatureInfo(aId, [INVOICING]);
        expect(review.alsoActivates?.map((activation) => [activation.app, unitsOf(activation.features)])).toEqual([[xId, { tracking: 'installed, selected', billing: 'off, selected' }]]);
        const watched = watchOperations(app, xId);
        const activation = await app.activateFeatures(aId, [INVOICING]).finally(() => watched.restore());

        expect(activation).toEqual({ activated: [INVOICING, LEDGER], alsoActivated: [{ app: xId, features: [BILLING] }] });
        expect(await filesBelow('safety/features/billing')).toContain('safety/features/billing/billing.feature.yml');
        // X's part comes first, under X's lock, and the lock is let go when it is done.
        expect(timeline.indexOf('ensureFeature billing')).toBeGreaterThanOrEqual(0);
        expect(timeline.indexOf('ensureFeature billing')).toBeLessThan(timeline.indexOf('ensureFeature invoicing'));
        expect(watched.lockedAtBilling).toEqual([true]);
        expect(app.isRunning(xId)).toBe(false);
        const after = await stateOf(app, xId, aId);
        expect({ x: after.x, a: after.a, applied: after.applied, migrated: after.migrated }).toEqual({ x: before.x, a: before.a, applied: before.applied, migrated: before.migrated });
        expect(wholeRecordOf(app, xId)).toEqual(x);
    });

    it('the review of an update of A whose installed ledger now needs billing lists billing of X, and the migrations of ledger', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await installDepot(app, aId, [LEDGER]);
        packageDependentImage(getRuntime(), 'a2');
        registerOnCandidate(getRuntime(), app, dependentPackage('a2').version, { bundle: DEPOT }, { hid: DEPOT_APP_HID, name: DEPOT_NAME });
        const before = await tree.files();
        const x = wholeRecordOf(app, xId);

        const review = await app.getUpdateInfo(aId);

        expect(featureOf(review, LEDGER)?.requires).toEqual([{ ...NEEDS_BILLING, state: 'coActivated', app: xId }]);
        expect(review.alsoActivates?.map((activation) => ({ app: activation.app, neededBy: activation.neededBy, units: unitsOf(activation.features) })))
            .toEqual([{ app: xId, neededBy: [LEDGER], units: { tracking: 'installed, selected', billing: 'off, selected' } }]);
        expect((review.migrations ?? []).map((migration) => migration.label)).toEqual(['ledger 1.1.0']);
        expect(String(recordOf(app, aId).updateChecksum)).toMatch(/^[0-9a-f]{64}$/);
        expect(await tree.files()).toEqual(before);
        expect(wholeRecordOf(app, xId)).toEqual(x);
    });

    // The migration of ledger in a2 sets a default for billing's field, so X's part runs before it.
    it('an update of A that gives the installed ledger a requirement on billing switches billing on before the migrations', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await installDepot(app, aId, [LEDGER]);
        const x = wholeRecordOf(app, xId);
        packageDependentImage(getRuntime(), 'a2');
        registerOnCandidate(getRuntime(), app, dependentPackage('a2').version, { bundle: DEPOT }, { hid: DEPOT_APP_HID, name: DEPOT_NAME });

        const review = await app.getUpdateInfo(aId);
        expect(featureOf(review, LEDGER)?.requires).toEqual([{ ...NEEDS_BILLING, state: 'coActivated', app: xId }]);
        expect(review.alsoActivates?.map((activation) => ({ app: activation.app, neededBy: activation.neededBy }))).toEqual([{ app: xId, neededBy: [LEDGER] }]);
        expect((review.migrations ?? []).map((migration) => migration.label)).toEqual(['ledger 1.1.0']);

        const watched = watchOperations(app, xId);
        try {
            await app.updateApp(aId);
        } finally {
            watched.restore();
        }

        expect(recordOf(app, aId).installedVersion).toBe('1.1.0');
        expect(wholeRecordOf(app, xId)).toEqual(x);
        expect(migrated).toEqual(['ledger 1.1.0']);
        expect(timeline.indexOf('ensureFeature billing')).toBeGreaterThanOrEqual(0);
        expect(timeline.indexOf('ensureFeature billing')).toBeLessThan(timeline.indexOf('migration ledger 1.1.0'));
        // X's part runs under X's lock, which the update lets go of when the part is done.
        expect(watched.lockedAtBilling).toEqual([true]);
        expect(app.isRunning(xId)).toBe(false);
    });

    /**
     * A installed without features, then ledger already there: its field lies live without its
     * yml, which makes the update count ledger as installed. So ledger is on by itself at the
     * update to a2, where it needs billing of X.
     */
    async function depotWithLedgerAlreadyThere(): Promise<{ app: AppService; xId: string; aId: string }> {
        const { app, xId, aId } = await installedPair(getRuntime());
        await installDepot(app, aId, []);
        const ledgerNo = dependentPackage('a2').configurations.find((document) => document._hid === DEPOT_HIDS.ledgerNo);
        if (ledgerNo === undefined) {
            throw new Error('a2 ships no field ledgerNo');
        }
        const { feature: _feature, ...field } = ledgerNo;
        await tree.seed({ 'depot/fields/ledgerNo.field.yml': yaml.dump(field) });
        packageDependentImage(getRuntime(), 'a2');
        registerOnCandidate(getRuntime(), app, dependentPackage('a2').version, { bundle: DEPOT }, { hid: DEPOT_APP_HID, name: DEPOT_NAME });
        return { app, xId, aId };
    }

    // Busy is transient, so it never leaves a feature off: while X is busy, the update is refused
    // before any write and runs no migration, though only ledger, which is already there, needs X.
    // Try again.
    it('refuses an update of A while X is busy, when ledger, already there, needs X, and runs no migration', async () => {
        const { app, xId, aId } = await depotWithLedgerAlreadyThere();
        const review = await app.getUpdateInfo(aId);
        expect(unitsOf(review.features)).toMatchObject({ ledger: 'alreadyThere, selected' });

        const held = holdRunLock(app, xId);
        try {
            const before = await stateOf(app, xId, aId);

            expect(await refusalOf(app.updateApp(aId))).toEqual([LINES.busy]);
            expect(await stateOf(app, xId, aId)).toEqual(before);
        } finally {
            await held.release();
        }

        expect(recordOf(app, aId).installedVersion).toBe('1.0.0');
        expect(migrated).toEqual([]);
        expect(await filesBelow('depot/features/ledger')).toEqual([]);
        expect(app.isRunning(xId)).toBe(false);
    });

    // A lasting refusal still leaves a feature on by itself off: X's image holds a newer version,
    // so its package no longer matches its consent. The update leaves ledger off and
    // goes on. Its objects keep their old shape, so its migration of the range still runs: nothing
    // would replay it later.
    it('an update of A whose ledger is already there and needs X, which cannot switch billing on, leaves ledger off and still runs its migration', async () => {
        const { app, aId } = await depotWithLedgerAlreadyThere();
        packageSafetyImage(getRuntime(), 'v2');
        const review = await app.getUpdateInfo(aId);
        expect(unitsOf(review.features)).toMatchObject({ ledger: 'alreadyThere' });

        await app.updateApp(aId);

        expect(recordOf(app, aId).installedVersion).toBe('1.1.0');
        expect(migrated).toEqual(['ledger 1.1.0']);
        expect(await filesBelow('depot/features/ledger')).toEqual([]);
        expect(liveLog).toContain(`Feature "ledger" stays off: ${LINES.packageChangedForLedger}`);
    });

    describe('a third installed app whose manifest names the bundle of X', () => {
        const SHARER_IMAGE = 'ghcr.io/acme/sharer:1.0.0';

        /** The sharer, installed before with a consent, its package as given. */
        async function installedSharer(app: AppService, configurations: ReadonlyArray<ServiceConfiguration>): Promise<string> {
            packageImage(getRuntime(), { name: 'sharer-svc', label: 'Sharer', hid: SHARER_APP_HID, bundle: SAFETY, version: '1.0.0' }, {
                config: configurations.map((document, index) => ({ name: `${String(index).padStart(4, '0')}.yml`, content: yaml.dump(document) })),
            }, SHARER_IMAGE);
            const { id } = await addApp(getRuntime(), { package: false, image: SHARER_IMAGE, name: 'sharer-svc', service: app });
            await recordInstalled(app, id);
            return id;
        }

        it('skips the sharer, whose package does not ship billing, and switches billing on in X', async () => {
            const { app, xId, aId } = await installedPair(getRuntime());
            await installedSharer(app, []);

            const review = await app.getInstallInfo(aId, [INVOICING]);

            expect(review.alsoActivates?.map((activation) => activation.app)).toEqual([xId]);
        });

        // A run locks every candidate it reads, and lets go of one it does not choose right after
        // the discovery: the sharer is free while X's part runs, and neither stays locked.
        it('installs A with invoicing past the sharer, which is not locked while X\'s part runs, nor after', async () => {
            const { app, xId, aId } = await installedPair(getRuntime());
            const sharer = await installedSharer(app, []);
            await app.getInstallInfo(aId, [INVOICING]);
            const watched = watchOperations(app, sharer);

            await app.installApp(aId, { features: [INVOICING] }).finally(() => watched.restore());

            expect(recordOf(app, aId).installed).toBe(true);
            expect(watched.lockedAtBilling).toEqual([false]);
            expect({ sharer: app.isRunning(sharer), x: app.isRunning(xId) }).toEqual({ sharer: false, x: false });
        });

        it('refuses invoicing when the sharer ships billing too', async () => {
            const { app, xId, aId } = await installedPair(getRuntime());
            await installedSharer(app, featurePackage('v1').configurations);

            await expectRefusedChoice(app, xId, aId, [INVOICING], [LINES.twoAppsDeliverBilling]);
        });
    });

    describe('a reapply and a reconcile of A, whose installed invoicing needs billing that X has off', () => {
        /** A installed before with invoicing and ledger: its record, its consent and what its install left in the tree. */
        async function depotInstalledByHand(app: AppService, aId: string): Promise<void> {
            await recordInstalled(app, aId);
            const shipped = dependentPackage('a1').configurations;
            const selected = shipped.filter((document) => (document.type === 'feature' ? document._hid !== CUSTOMS_DESK : document.feature !== CUSTOMS_DESK));
            await tree.deliver(selected, { name: DEPOT_NAME, bundle: DEPOT }, undefined, shipped);
        }

        it('refuses the reapply, which switches on no feature of another app, and writes nothing', async () => {
            const { app, xId, aId } = await installedPair(getRuntime());
            await depotInstalledByHand(app, aId);
            const before = await stateOf(app, xId, aId);

            expect(await refusalOf(app.reapplyConfiguration(aId))).toEqual([LINES.reapplyLeavesOtherAppOff]);
            expect(await stateOf(app, xId, aId)).toEqual(before);
        });

        it('refuses the reconcile, which switches on no feature of another app, and writes nothing', async () => {
            const { app, xId, aId } = await installedPair(getRuntime());
            await depotInstalledByHand(app, aId);
            const before = await stateOf(app, xId, aId);

            expect(await refusalOf(app.exclusively(aId, () => performInstall(app, aId, true)))).toEqual([LINES.reconcileLeavesOtherAppOff]);
            expect(await stateOf(app, xId, aId)).toEqual(before);
        });

        it('refuses the reconcile of an update, which switches on no feature of another app, locks nothing of X and writes nothing', async () => {
            const { app, xId, aId } = await installedPair(getRuntime());
            await depotInstalledByHand(app, aId);
            const before = await stateOf(app, xId, aId);

            expect(await refusalOf(app.exclusively(aId, () => performUpdate(app, aId, { fromVersion: '1.0.0' })))).toEqual([LINES.reconcileLeavesOtherAppOff]);
            expect(await stateOf(app, xId, aId)).toEqual(before);
            expect(app.isRunning(xId)).toBe(false);
        });
    });

    // A core migration of depot sets a default for ledger's field: the strict reference check has
    // a line for that migration target, since the core never builds on a feature of its bundle.
    // Depot was installed before with ledger, and its reconciles go on with the line as a warning.
    describe('A installed before with a core migration on a field of its feature ledger', () => {
        const coreMigrationIntoFeature = 'core into ledger 1.0.0 (1.0.0): "setDefault" targets field "ledgerNo" of feature "ledger" — the core never builds on a feature of its bundle';

        /** A installed by hand with ledger, from the variant whose core migration targets ledger's field. */
        async function depotWithLedger(): Promise<{ app: AppService; aId: string }> {
            const { app, aId } = await installedPair(getRuntime());
            packageDependentImage(getRuntime(), 'a1', { variant: 'withCoreMigrationIntoFeature' });
            await recordInstalled(app, aId);
            const shipped = dependentPackage('a1', 'withCoreMigrationIntoFeature').configurations;
            const selected = shipped.filter((document) => (document.type === 'feature' ? document._hid === LEDGER : document.feature === undefined || document.feature === LEDGER));
            await tree.deliver(selected, { name: DEPOT_NAME, bundle: DEPOT }, undefined, shipped);
            return { app, aId };
        }

        it('lets the reconcile of an install and of an update go on and writes the line to the live document and the system log', async () => {
            const { app, aId } = await depotWithLedger();
            registerOnCandidate(getRuntime(), app, '1.0.0', { bundle: DEPOT }, { hid: DEPOT_APP_HID, name: DEPOT_NAME });

            await app.exclusively(aId, () => performInstall(app, aId, true));
            await app.exclusively(aId, () => performUpdate(app, aId, { fromVersion: '1.0.0' }));

            expect(liveLog.filter((line) => line.includes(coreMigrationIntoFeature))).toHaveLength(2);
            expect(systemLog.filter((entry) => entry.message.includes(coreMigrationIntoFeature))).toHaveLength(2);
        });
    });

    describe('X installed before its package had to declare what tracking needs', () => {
        /** X installed before with tracking, whose yml does not require masterdata though it docks into it. */
        async function safetyInstalledWithoutRequires(): Promise<{ app: AppService; xId: string }> {
            const configurations = withRequires(featurePackage('v1').configurations, TRACKING, []);
            packageSafetyImage(getRuntime(), 'v1', { configurations });
            const { app, id: xId } = await addApp(getRuntime(), { package: false });
            await recordInstalled(app, xId);
            const selected = configurations.filter((document) => (document.type === 'feature' ? document._hid === TRACKING : document.feature === undefined || document.feature === TRACKING));
            await tree.deliver(selected, { name: 'shipping-svc', bundle: SAFETY }, undefined, configurations);
            return { app, xId };
        }

        /** Every warning the runs wrote: the system log and the live documents. */
        function warnings(): Array<string> {
            return [...systemLog.map((entry) => entry.message), ...liveLog];
        }

        it('lets the reapply go on and writes the line of the strict reference check as a warning', async () => {
            const { app, xId } = await safetyInstalledWithoutRequires();

            await expect(app.reapplyConfiguration(xId)).resolves.toEqual({ reapplied: true });

            expect(warnings().filter((line) => line.includes(LINES.trackingIntoMasterdata))).toHaveLength(1);
        });

        // The warning says the run went on, so it is written once every check has passed. Here
        // the instance holds a namesake of the menu orders, which the validation refuses.
        it('writes no warning for a reapply that the validation refuses after the plan', async () => {
            const { app, xId } = await safetyInstalledWithoutRequires();
            const namesake = 'Menu.6b104b87415faea0825747c7';
            await tree.seed({ 'safety/menus/ordersCopy.menu.yml': yaml.dump({ _hid: namesake, type: 'menu', bundle: SAFETY, name: 'orders', label: 'Orders' }) });

            const refused = await refusalOf(app.reapplyConfiguration(xId));

            expect(refused).toEqual([`menu "orders": this instance has menu "orders" of bundle ${SAFETY} under ${namesake} — a writer would take over its file and keep that hid`]);
            expect(warnings().filter((line) => line.includes(LINES.trackingIntoMasterdata))).toEqual([]);
        });

        it('lets the reconcile go on and writes the line of the strict reference check as a warning', async () => {
            const { app, xId } = await safetyInstalledWithoutRequires();

            await app.exclusively(xId, () => performInstall(app, xId, true));

            expect(recordOf(app, xId).installed).toBe(true);
            expect(warnings().some((line) => line.includes(LINES.trackingIntoMasterdata))).toBe(true);
        });

        it('lets the reconcile of an update go on and writes the line of the strict reference check as a warning', async () => {
            const { app, xId } = await safetyInstalledWithoutRequires();
            const version = String(app.requireAppById(xId).values.version);
            registerOnCandidate(getRuntime(), app, version, { bundle: SAFETY });

            await app.exclusively(xId, () => performUpdate(app, xId, { fromVersion: version }));

            expect(liveLog.filter((line) => line.includes(LINES.trackingIntoMasterdata))).toHaveLength(1);
            expect(systemLog.filter((entry) => entry.message.includes(LINES.trackingIntoMasterdata))).toHaveLength(1);
        });

        it('refuses a later activation with the line of the strict reference check, at the review and at the run, before any write', async () => {
            const { app, xId } = await safetyInstalledWithoutRequires();
            const before = await tree.files();

            expect(await refusalOf(app.getFeatureInfo(xId, [BILLING]))).toEqual([LINES.trackingIntoMasterdata]);
            expect(await refusalOf(app.activateFeatures(xId, [BILLING]))).toEqual([LINES.trackingIntoMasterdata]);
            expect(await tree.files()).toEqual(before);
        });
    });
});
