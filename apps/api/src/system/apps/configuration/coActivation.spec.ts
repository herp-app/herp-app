import { jest } from '@jest/globals';
import Axios from 'axios';
import * as yaml from 'js-yaml';
import type { IRequirement } from 'herp-types';
import {
    DEPOT_IMAGE, DEPOT_NAME, addApp, breakInstallRunAfter, holdRunLock, installedPair, isolateAppService, packageDependentImage, packageSafetyImage,
    registerOnCandidate, registration, setupApps, stubInstallUsers, trackerOnlyStub, useAppDataPath, useFakeRuntime, wholeRecordOf, IMAGE,
} from '../../../../test/appsHarness.js';
import { fixtureHid } from '../../../../test/configTree/configTree.js';
import { DEPOT, DEPOT_APP_HID, INVOICING, WAREHOUSE } from '../../../../test/delivery/dependentPackage.js';
import { breakAfter, useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { BILLING, CUSTOMS, HIDS, SAFETY, SIDEBAR_LAYOUT, TRACKING, featurePackage, masterdataSeed, withRequires } from '../../../../test/delivery/featurePackage.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import CoreUpdateService from '../../coreUpdate/CoreUpdateService.js';
import MigrationService from '../../migrations/MigrationService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import AppError from '../AppError.js';
import AppService from '../AppService.js';
import AppInstallDocumentService, { INSTALL_STEPS } from '../live/AppInstallDocument.js';
import { PACKAGE_READ_TIMEOUT_MS } from '../package/installationSource.js';
import { activateFeatures } from './activateFeatures.js';
import { deliveryContextOf } from './coActivation.js';
import type { IOtherAppPackage, IOtherAppRecord, IRefusedPackage } from './deliveryContext.js';

/**
 * @file The delivery context of a review or a run (coActivation.ts, deliveryContextOf), on two
 * apps that build on each other: the safety app (X, installed) and the depot app (A, added). The
 * context reads the instance once, however often the plans of the run ask. It lists the apps whose
 * manifest names a bundle, installed or not, without the app whose run plans. It reads the package
 * of another app under that app's consent, with the timeout of a read that must not keep a run
 * waiting, and answers the tail of a line that names the app when the package no longer matches
 * (naming the waiting version, escaped), cannot be read (never an error of the service, its reason
 * escaped), or has a consent of the old format. An app that is not installed has no package to read. AppService.readInstallation
 * passes the timeout to the endpoint of an app the core does not run.
 *
 * The context of a run locks each installed app it lists, once, and lists one that another run
 * holds as busy, without a lock. It lets go of one app (release) or of all (releaseAll), and a core
 * update refuses it. A review locks nothing. An install or update that switches on a feature of
 * another app runs the step 'dependencies' right after the validation and before the step 'user'
 * of an install, applies that part there
 * (before the migrations of an update), and lets go of every lock when it ends: also when its plan
 * throws, and when the part of the other app breaks in an update or an activation. A part of
 * another app that does not validate on this instance refuses the run before its first write, with
 * the name of that app in front. An install and an update write the features that stay off to their
 * live document, also one that stays off because a feature it switches on cannot be met, with the
 * line of what cannot be met there. An
 * activation writes them to its live document too, and not to the system log. Every run writes
 * those of another app's part to both, naming that app. The runs of three apps in a chain are in
 * coActivation.chain.spec.ts.
 */

/** The line of a run whose part of the safety app broke. */
const PARTLY_ON = '"Safety net" was switched on only in part: reapply "Safety net", then run this again';

/** A package answer as a spec compares it: the tail of a refusal, or the version and the feature hids it ships. */
function answerOf(answer: IOtherAppPackage | IRefusedPackage): string {
    if ('refused' in answer) {
        return answer.refused;
    }
    const documents: ReadonlyArray<Readonly<Record<string, unknown>>> = answer.installation.configurations ?? [];
    const features = documents.filter((document) => document.type === 'feature').map((document) => String(document._hid));
    return `${answer.app.label} ${answer.version}: ${features.join(', ')}`;
}

describe('the delivery context of a review (deliveryContextOf)', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath();
    stubInstallUsers(test);
    const tree = useDeliveryTree('co-activation-context', { test, reloadOnApply: true });

    let tracker: ReturnType<typeof trackerOnlyStub>;

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        tracker = trackerOnlyStub();
    });

    afterEach(() => {
        tracker.restore();
    });

    /** X installed with its default and A added, on the masterdata seed. */
    async function pair(): Promise<{ app: AppService; xId: string; aId: string }> {
        return installedPair(getRuntime());
    }

    /** The record of X as the context of A lists it. */
    function xRecordOf(app: AppService, aId: string): IOtherAppRecord {
        const [record] = deliveryContextOf(app, app.requireAppById(aId), 'review').appsOfBundle(SAFETY);
        return record;
    }

    it('reads the instance once, however often a plan asks, and answers the same read', async () => {
        const { app, aId } = await pair();
        const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree');
        // The harness answers getAll with a mock of its own: count the calls of this test only.
        const live = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll');
        const earlier = live.mock.calls.length;
        const counts: Array<number> = [];
        try {
            const context = deliveryContextOf(app, app.requireAppById(aId), 'review');
            const first = await context.instance();
            const second = await context.instance();
            expect(second).toBe(first);
            counts.push(scan.mock.calls.length, live.mock.calls.length - earlier);
        } finally {
            scan.mockRestore();
        }

        expect(counts).toEqual([1, 1]);
    });

    it('lists the apps whose manifest names a bundle, installed or not, and leaves the app that runs out', async () => {
        const { app, xId, aId } = await pair();

        const ofA = deliveryContextOf(app, app.requireAppById(aId), 'review');
        const ofX = deliveryContextOf(app, app.requireAppById(xId), 'review');

        expect(ofA.runner).toBe(aId);
        expect(ofA.appsOfBundle(SAFETY)).toEqual([{ hid: xId, label: 'Safety net', bundle: SAFETY, installed: true }]);
        expect(ofA.appsOfBundle(DEPOT)).toEqual([]);
        expect(ofX.appsOfBundle(DEPOT)).toEqual([{ hid: DEPOT_APP_HID, label: 'Depot', bundle: DEPOT, installed: false }]);
        expect(ofX.appsOfBundle(SAFETY)).toEqual([]);
    });

    it('answers the package of an installed app under its consent, with the version the consent covers', async () => {
        const { app, aId } = await pair();
        const context = deliveryContextOf(app, app.requireAppById(aId), 'review');

        expect(answerOf(await context.consentedPackage(xRecordOf(app, aId)))).toMatch(new RegExp(`^Safety net 1\\.1\\.0: .*${BILLING}`));
    });

    it('reads the package of another app with the timeout of a read that must not keep a run waiting', async () => {
        const { app, xId, aId } = await pair();
        const read = jest.spyOn(app, 'readInstallation');
        let options: unknown;
        try {
            await deliveryContextOf(app, app.requireAppById(aId), 'review').consentedPackage(xRecordOf(app, aId));
            options = read.mock.calls.find(([record]) => record._hid.toString() === xId)?.[2];
        } finally {
            read.mockRestore();
        }

        expect(options).toEqual({ timeout: PACKAGE_READ_TIMEOUT_MS });
    });

    it('answers the tail of the line for a package that no longer matches its consent, with the version that waits', async () => {
        const { app, aId } = await pair();
        packageSafetyImage(getRuntime(), 'v2');

        const answer = await deliveryContextOf(app, app.requireAppById(aId), 'review').consentedPackage(xRecordOf(app, aId));

        expect(answerOf(answer)).toBe('whose package no longer matches what was installed — update "Safety net" first (version 1.2.0 is waiting)');
    });

    // An app that is not managed registers its version itself: a line break in it would start another
    // line of the refusal.
    it('escapes the version that waits in the tail of the line for a package that no longer matches', async () => {
        const { app, aId } = await pair();
        packageSafetyImage(getRuntime(), 'v2');
        const pending = jest.spyOn(app, 'getPendingUpdate').mockResolvedValue({ version: '1.2.0\n- forged' });

        const answer = await deliveryContextOf(app, app.requireAppById(aId), 'review').consentedPackage(xRecordOf(app, aId)).finally(() => pending.mockRestore());

        expect(answerOf(answer)).toBe('whose package no longer matches what was installed — update "Safety net" first (version 1.2.0\\n- forged is waiting)');
    });

    // The docker daemon not answering is a 503 of the service. For the run of another app it is a
    // line of that run: the plan refuses it as bad data, naming the app.
    it('answers the tail of the line for a package that cannot be read, and throws nothing', async () => {
        const { app, aId } = await pair();
        const runtime = getRuntime();
        const readFiles = runtime.readFiles.bind(runtime);
        const failing = jest.spyOn(runtime, 'readFiles').mockImplementation(async (image, paths, options) => {
            if (image === IMAGE) {
                throw new AppError('runtimeError', 'the docker daemon does not answer');
            }
            return readFiles(image, paths, options);
        });
        let answer: IOtherAppPackage | IRefusedPackage;
        try {
            answer = await deliveryContextOf(app, app.requireAppById(aId), 'review').consentedPackage(xRecordOf(app, aId));
        } finally {
            failing.mockRestore();
        }

        expect(answerOf(answer)).toBe('whose package cannot be read: the docker daemon does not answer');
    });

    // A line break in the reason would start another line of the refusal.
    it('escapes the reason a package cannot be read', async () => {
        const { app, aId } = await pair();
        const runtime = getRuntime();
        const failing = jest.spyOn(runtime, 'readFiles').mockRejectedValue(new AppError('runtimeError', 'the daemon said:\n- no'));
        let answer: IOtherAppPackage | IRefusedPackage;
        try {
            answer = await deliveryContextOf(app, app.requireAppById(aId), 'review').consentedPackage(xRecordOf(app, aId));
        } finally {
            failing.mockRestore();
        }

        expect(answerOf(answer)).toBe('whose package cannot be read: the daemon said:\\n- no');
    });

    it('answers the tail for a consent of the old format, which nothing can be checked against', async () => {
        const { app, xId, aId } = await pair();
        await app.writeApp(app.requireAppById(xId), { installationChecksum: '$2b$10$legacy' });

        const answer = await deliveryContextOf(app, app.requireAppById(aId), 'review').consentedPackage(xRecordOf(app, aId));

        expect(answerOf(answer)).toBe('whose consent on record has an older format, so nothing can be checked against it — update "Safety net" first');
    });

    it('answers that an app that is not installed has no package to read', async () => {
        const { app, xId } = await pair();
        const [depot] = deliveryContextOf(app, app.requireAppById(xId), 'review').appsOfBundle(DEPOT);

        expect(answerOf(await deliveryContextOf(app, app.requireAppById(xId), 'review').consentedPackage(depot))).toBe('which is not installed');
    });
});

describe('the read of the package of an app the core does not run', () => {
    isolateAppService();
    setupApps();
    useFakeRuntime();

    // The timeout bounds the ask over http. An install of the app itself waits as long as it takes.
    it('passes the timeout to the endpoint of the app', async () => {
        const app = AppService.getInstance();
        const external = await app.registerApp(registration('127.0.0.1:6100'));
        const get = jest.spyOn(Axios, 'get').mockRejectedValue(new Error('connect ECONNREFUSED'));
        let options: unknown;
        try {
            await expect(app.readInstallation(external, undefined, { timeout: PACKAGE_READ_TIMEOUT_MS })).rejects.toThrow('no connection to app');
            options = get.mock.calls[0]?.[1];
        } finally {
            get.mockRestore();
        }

        expect(options).toEqual({ timeout: PACKAGE_READ_TIMEOUT_MS });
    });
});

describe('the delivery context of a run, and the runs that switch on features of another app', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath({ updateConfirmTimeoutMs: 3000 });
    stubInstallUsers(test);
    const tree = useDeliveryTree('co-activation-run', { test, reloadOnApply: true });

    let tracker: ReturnType<typeof trackerOnlyStub>;
    let restore: Array<() => void> = [];

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        tracker = trackerOnlyStub();
        const migrations = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration').mockResolvedValue(null);
        restore = [() => migrations.mockRestore(), () => tracker.restore()];
    });

    afterEach(() => {
        restore.forEach((undo) => undo());
    });

    /** The keys of the steps of the last run of an app, each with its state. */
    function stepsOf(appHid: string): Array<string> {
        return (AppInstallDocumentService.getInstance().getRun(appHid)?.steps ?? []).map((step) => `${step.key} ${step.status}`);
    }

    /** The lines of the live document of the last run of an app. */
    function liveLinesOf(appHid: string): Array<string> {
        return (AppInstallDocumentService.getInstance().getRun(appHid)?.log ?? []).map((entry) => entry.message);
    }

    it('locks each installed app it lists once, and lets go of one by release and of all by releaseAll', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        const context = deliveryContextOf(app, app.requireAppById(aId), 'run');

        expect(context.appsOfBundle(SAFETY)).toEqual([{ hid: xId, label: 'Safety net', bundle: SAFETY, installed: true }]);
        expect(app.isRunning(xId)).toBe(true);
        expect(context.appsOfBundle(SAFETY)).toHaveLength(1);
        expect(context.held()).toEqual([xId]);

        context.release(xId);
        expect(app.isRunning(xId)).toBe(false);
        context.appsOfBundle(SAFETY);
        expect(app.isRunning(xId)).toBe(true);
        context.releaseAll();
        expect({ running: app.isRunning(xId), held: context.held() }).toEqual({ running: false, held: [] });
    });

    it('lists an app another run holds as busy, and takes no lock of it', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        const held = holdRunLock(app, xId);
        try {
            const context = deliveryContextOf(app, app.requireAppById(aId), 'run');

            expect(context.appsOfBundle(SAFETY)).toEqual([{ hid: xId, label: 'Safety net', bundle: SAFETY, installed: true, busy: true }]);
            expect(context.held()).toEqual([]);
            context.releaseAll();
            // The lock stays with the run that holds it.
            expect(app.isRunning(xId)).toBe(true);
        } finally {
            await held.release();
        }
        expect(app.isRunning(xId)).toBe(false);
    });

    it('locks no app that is not installed, and a review locks none', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());

        expect(deliveryContextOf(app, app.requireAppById(xId), 'run').appsOfBundle(DEPOT)).toEqual([
            { hid: DEPOT_APP_HID, label: 'Depot', bundle: DEPOT, installed: false },
        ]);
        deliveryContextOf(app, app.requireAppById(aId), 'review').appsOfBundle(SAFETY);

        expect({ x: app.isRunning(xId), a: app.isRunning(aId) }).toEqual({ x: false, a: false });
    });

    it('refuses to lock while a core update runs, and holds nothing', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        const context = deliveryContextOf(app, app.requireAppById(aId), 'run');
        const update = jest.spyOn(CoreUpdateService.getInstance(), 'isUpdateRunning').mockReturnValue(true);
        try {
            expect(() => context.appsOfBundle(SAFETY)).toThrow('A core update is running — app installations and updates wait until the core is back.');
        } finally {
            update.mockRestore();
        }

        expect({ running: app.isRunning(xId), held: context.held() }).toEqual({ running: false, held: [] });
    });

    it('shows the step dependencies right after the validation in an install that switches on billing of X, and nothing of it without', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        const plain = INSTALL_STEPS.map((step) => step.key);

        await app.getInstallInfo(aId, [INVOICING]);
        // The steps in the order they ran: the list of the live document is fixed at the start.
        const live = AppInstallDocumentService.getInstance();
        const setStep = live.setStep.bind(live);
        const ran: Array<string> = [];
        const steps = jest.spyOn(live, 'setStep').mockImplementation((appHid, key, status, error) => {
            ran.push(`${key} ${status}`);
            setStep(appHid, key, status, error);
        });
        await app.installApp(aId, { features: [INVOICING] }).finally(() => steps.mockRestore());

        expect(ran.slice(0, 6)).toEqual(['validation running', 'validation done', 'dependencies running', 'dependencies done', 'user running', 'user done']);
        expect(stepsOf(aId).slice(0, 3)).toEqual(['validation done', 'dependencies done', 'user done']);
        expect(stepsOf(aId).map((step) => step.split(' ')[0]).filter((key) => key !== 'dependencies')).toEqual(plain);
        expect(liveLinesOf(aId)).toContain('Switched on "billing" of "Safety net"');
        // X's own install, before, switched on nothing of another app.
        expect(stepsOf(xId).map((step) => step.split(' ')[0])).toEqual(plain);
    });

    it('switches on billing of X in the step dependencies of an update, before its migrations', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await app.getInstallInfo(aId, []);
        await app.installApp(aId, { features: [] });
        const x = wholeRecordOf(app, xId);
        // The same documents under a new version.
        packageDependentImage(getRuntime(), 'a1', { manifest: { version: '1.0.1' } });
        registerOnCandidate(getRuntime(), app, '1.0.1', { bundle: DEPOT }, { hid: DEPOT_APP_HID, name: DEPOT_NAME });

        await app.getUpdateInfo(aId, [INVOICING]);
        await app.updateApp(aId, { features: [INVOICING] });

        expect(stepsOf(aId).slice(0, 3)).toEqual(['validation done', 'dependencies done', 'migrations done']);
        expect(liveLinesOf(aId)).toContain('Switched on "billing" of "Safety net"');
        expect((await tree.files()).has('safety/features/billing/billing.feature.yml')).toBe(true);
        expect(wholeRecordOf(app, xId)).toEqual(x);
        expect(app.isRunning(xId)).toBe(false);
    });

    it('lets go of every lock when the plan of the run throws', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await app.getInstallInfo(aId, []);
        // X's package changed, and asking for the version that waits fails.
        packageSafetyImage(getRuntime(), 'v2');
        const pending = jest.spyOn(app, 'getPendingUpdate').mockRejectedValue(new Error('the registry went away'));
        try {
            await expect(app.installApp(aId, { features: [INVOICING] })).rejects.toThrow('the registry went away');
            expect(pending).toHaveBeenCalled();
        } finally {
            pending.mockRestore();
        }

        expect({ x: app.isRunning(xId), a: app.isRunning(aId) }).toEqual({ x: false, a: false });
    });

    it('lets go of every lock when the part of another app breaks in an update', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await app.getInstallInfo(aId, []);
        await app.installApp(aId, { features: [] });
        packageDependentImage(getRuntime(), 'a1', { manifest: { version: '1.0.1' } });
        registerOnCandidate(getRuntime(), app, '1.0.1', { bundle: DEPOT }, { hid: DEPOT_APP_HID, name: DEPOT_NAME });
        await app.getUpdateInfo(aId, [INVOICING]);
        const broken = breakInstallRunAfter('ensureFeature', 'billing');

        await expect(app.updateApp(aId, { features: [INVOICING] }).finally(() => broken.restore())).rejects.toThrow(PARTLY_ON);

        expect({ x: app.isRunning(xId), a: app.isRunning(aId) }).toEqual({ x: false, a: false });
    });

    it('lets go of every lock when the part of another app breaks in an activation', async () => {
        const { app, xId, aId } = await installedPair(getRuntime());
        await app.getInstallInfo(aId, []);
        await app.installApp(aId, { features: [] });

        await expect(activateFeatures(app, aId, [INVOICING], breakAfter('ensureFeature', 'billing'))).rejects.toThrow(PARTLY_ON);

        expect(app.isRunning(xId)).toBe(false);
    });

    it('refuses a part of another app that does not validate on this instance before the first write, with the name of that app in front', async () => {
        // Billing's dock into tracking's form places a field that no instance and no package has.
        const unknownField = fixtureHid('Field__string', 'unknownField');
        const safety = featurePackage('v1').configurations.map((document) => (document._hid === HIDS.trackingForm && document.feature === BILLING
            ? { ...document, layouts: [{ layout: SIDEBAR_LAYOUT, slots: [{ slotId: 'right', element: { field: { fieldReference: unknownField } } }] }] }
            : document));
        packageSafetyImage(getRuntime(), 'v1', { configurations: safety });
        const { app, id: xId } = await addApp(getRuntime(), { package: false });
        await app.getInstallInfo(xId);
        await app.installApp(xId);
        packageDependentImage(getRuntime(), 'a1');
        const { id: aId } = await addApp(getRuntime(), { package: false, image: DEPOT_IMAGE, name: DEPOT_NAME, service: app });
        await app.getInstallInfo(aId, []);
        const before = await tree.files();

        const refused = await app.installApp(aId, { features: [INVOICING] }).then(() => '(not refused)', (error: unknown) => (error instanceof Error ? error.message : String(error)));

        expect(refused).toMatch(/^app "Safety net": .*unknown reference/s);
        expect(await tree.files()).toEqual(before);
        expect({ x: app.isRunning(xId), installed: app.requireAppById(aId).values.installed === true }).toEqual({ x: false, installed: false });
    });

    it('writes the features already there that stay off to the live document of an update', async () => {
        const { app, xId } = await installedPair(getRuntime(), { safetyFeatures: [] });
        // Tracking's menu as a whole object of the core, as a hand-built tree holds it: the update adopts tracking.
        const trackingMenu = featurePackage('v1').configurations.find((document) => document._hid === HIDS.trackingMenu);
        if (trackingMenu === undefined) {
            throw new Error('v1 ships no menu of tracking');
        }
        const { feature: _feature, ...menu } = trackingMenu;
        await tree.seed({ 'safety/menus/tracking.menu.yml': yaml.dump(menu) });
        // The next version lets tracking need customs, which it does not ship.
        packageSafetyImage(getRuntime(), 'v1', { package: { trackingNeedsCustoms: true }, manifest: { version: '1.1.1' } });
        registerOnCandidate(getRuntime(), app, '1.1.1', { bundle: SAFETY });

        await app.getUpdateInfo(xId);
        await app.updateApp(xId);

        expect(app.requireAppById(xId).values.installedVersion).toBe('1.1.1');
        expect(liveLinesOf(xId)).toContain('Feature "tracking" stays off: feature "tracking" needs feature "Customs" of its bundle "safety", which this package does not deliver');
    });

    it('writes the features on by default that stay off to the live document of the run', async () => {
        // Tracking, on by default, needs customs, which version 1 does not ship.
        packageSafetyImage(getRuntime(), 'v1', { package: { trackingNeedsCustoms: true } });
        const { app, id } = await addApp(getRuntime(), { package: false });

        await app.getInstallInfo(id);
        await app.installApp(id);

        expect(liveLinesOf(id)).toContain('Feature "tracking" stays off: feature "tracking" needs feature "Customs" of its bundle "safety", which this package does not deliver');
    });

    // Billing, on by default here, needs only tracking, which stays off: billing stays off with it,
    // and its line names what tracking cannot meet.
    it('writes a feature on by default that stays off because a feature it switches on cannot be met, with that line', async () => {
        const configurations = featurePackage('v1', { trackingNeedsCustoms: true }).configurations
            .map((document) => (document._hid === BILLING ? { ...document, enabledByDefault: true } : document));
        packageSafetyImage(getRuntime(), 'v1', { configurations });
        const { app, id } = await addApp(getRuntime(), { package: false });

        await app.getInstallInfo(id);
        await app.installApp(id);

        expect(liveLinesOf(id).filter((line) => line.includes('stays off'))).toEqual([
            'Feature "tracking" stays off: feature "tracking" needs feature "Customs" of its bundle "safety", which this package does not deliver',
            'Feature "billing" stays off: feature "tracking" needs feature "Customs" of its bundle "safety", which this package does not deliver',
        ]);
    });

    /**
     * X installed with tracking from version 2, in which `feature` also needs a bundle this instance
     * does not have, with the menu of `feature` lying on the instance: `feature` is already there.
     */
    async function safetyWithBrokenFeatureThere(feature: string, menu: string, requires: ReadonlyArray<IRequirement> = []): Promise<{ app: AppService; xId: string }> {
        const configurations = withRequires(featurePackage('v2').configurations, feature, [...requires, { bundle: WAREHOUSE, label: 'Warehouse' }]);
        packageSafetyImage(getRuntime(), 'v2', { configurations });
        const { app, id: xId } = await addApp(getRuntime(), { package: false });
        await app.getInstallInfo(xId);
        await app.installApp(xId);
        const shipped = configurations.find((document) => document._hid === menu && document.type === 'menu');
        if (shipped === undefined) {
            throw new Error('version 2 ships no such menu');
        }
        const { feature: _feature, ...stored } = shipped;
        await tree.seed({ [`safety/menus/${String(stored.name)}.menu.yml`]: yaml.dump(stored) });
        return { app, xId };
    }

    /** The messages the system log gets while `run` runs. */
    async function systemLogOf(run: () => Promise<unknown>): Promise<Array<string>> {
        const messages: Array<string> = [];
        const logged = jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation((options) => {
            messages.push(options.message);
            const category = options.category ?? 'administration';
            return { id: 'log', message: options.message, category, variant: options.variant, readableOnUi: true, source: options.source, timestamp: '' };
        });
        await run().finally(() => logged.mockRestore());
        return messages;
    }

    const STAYS_OFF = `needs "Warehouse" (${WAREHOUSE}), which this instance does not have — install "Warehouse" first`;

    // An activation has a live document, as an install and an update have: what stays off goes there.
    it('writes a feature already there that stays off to the live document of an activation, not to the system log', async () => {
        const { app, xId } = await safetyWithBrokenFeatureThere(BILLING, HIDS.billingMenu, [{ bundle: SAFETY, feature: TRACKING, label: 'Tracking' }]);

        const messages = await systemLogOf(() => activateFeatures(app, xId, [CUSTOMS]));

        expect(liveLinesOf(xId)).toContain(`Feature "billing" stays off: feature "billing" ${STAYS_OFF}`);
        expect(messages.filter((message) => message.includes('stays off'))).toEqual([]);
    });

    it('writes a feature of another app that stays off in its part to the live document and the system log of the run', async () => {
        const { app, xId } = await safetyWithBrokenFeatureThere(CUSTOMS, HIDS.customsMenu);
        packageDependentImage(getRuntime(), 'a1');
        const { id: aId } = await addApp(getRuntime(), { package: false, image: DEPOT_IMAGE, name: DEPOT_NAME, service: app });
        await app.getInstallInfo(aId, [INVOICING]);

        const messages = await systemLogOf(() => app.installApp(aId, { features: [INVOICING] }));

        const line = `Feature "customs" of "Safety net" stays off: feature "customs" ${STAYS_OFF}`;
        expect(liveLinesOf(aId)).toContain(line);
        expect(messages).toContain(line);
        expect(app.requireAppById(xId).values.installed).toBe(true);
    });
});
