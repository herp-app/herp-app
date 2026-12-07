import { jest } from '@jest/globals';
import * as yaml from 'js-yaml';
import type { IRequirement } from 'herp-types';
import {
    addApp, installedPair, isolateAppService, packageDependentImage, packageImage, recordInstalled, setupApps, stubInstallUsers, trackerOnlyStub, useAppDataPath,
    useFakeRuntime, watchAppStates,
} from '../../../../test/appsHarness.js';
import {
    DEPOT, DEPOT_HIDS, GATE, INVOICING, LEDGER, YARD, YARD_APP_HID, dependentPackage, yardPackage,
} from '../../../../test/delivery/dependentPackage.js';
import { recordOperations, useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import {
    BILLING, CUSTOMS, SAFETY, TRACKING, masterdataSeed, withRequires, type FixtureVersion,
} from '../../../../test/delivery/featurePackage.js';
import type { MigrationProgress } from '../../migrations/MigrationExecutor.js';
import MigrationService from '../../migrations/MigrationService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import type AppService from '../AppService.js';
import { activateFeatures } from './activateFeatures.js';

/**
 * @file The runs that switch on features of other apps in a chain (coActivation.ts), at AppService
 * level: the depot app (A) needs a feature of the safety app (X) and gate of the yard app (Y), and
 * gate needs billing of X. The activation of A switches on X once, with what A and Y need, when one
 * plan of X selects the features of the other, and else in two parts. Either way it holds the lock
 * of each app from the plan on until the last part of that app is done, announces and logs each app
 * once, and the review and the answer have one entry per app. A part that breaks between the two
 * parts of X announces X too, whose first part is done.
 */

describe('a run that switches on features of two other apps in a chain', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath();
    stubInstallUsers(test);
    const tree = useDeliveryTree('co-activation-chain', { test, reloadOnApply: true });
    const appStates = watchAppStates();

    const YARD_IMAGE = 'ghcr.io/acme/yard:1.0.0';
    const NEEDS_GATE: IRequirement = { bundle: YARD, feature: GATE, label: 'Gate' };
    const NEEDS_LEDGER: IRequirement = { bundle: DEPOT, feature: LEDGER, label: 'Ledger' };

    let tracker: ReturnType<typeof trackerOnlyStub>;
    let restore: Array<() => void> = [];
    /** The messages of the system log. */
    let systemLog: Array<string>;

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        tracker = trackerOnlyStub();
        systemLog = [];
        const migrations = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration').mockResolvedValue(null);
        const logged = jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation((options) => {
            systemLog.push(options.message);
            const category = options.category ?? 'administration';
            return { id: 'log', message: options.message, category, variant: options.variant, readableOnUi: true, source: options.source, timestamp: '' };
        });
        restore = [() => migrations.mockRestore(), () => tracker.restore(), () => logged.mockRestore()];
    });

    afterEach(() => {
        restore.forEach((undo) => undo());
    });

    /**
     * X installed at a version with nothing switched on, Y installed with gate off, and A installed
     * without a feature, whose invoicing needs a feature of X, gate and ledger, in this order unless
     * `requires` gives another. A's form of invoicing, which places billing's field, is left out.
     */
    async function threeApps(
        safetyVersion: FixtureVersion,
        needsOfX: IRequirement,
        requires: ReadonlyArray<IRequirement> = [needsOfX, NEEDS_GATE, NEEDS_LEDGER],
    ): Promise<{ app: AppService; xId: string; yId: string; aId: string }> {
        const runtime = getRuntime();
        const { app, xId, aId } = await installedPair(runtime, { safetyVersion, safetyFeatures: [] });
        const yard = yardPackage();
        packageImage(runtime, { name: 'yard-svc', label: 'Yard', hid: YARD_APP_HID, bundle: YARD, version: '1.0.0' }, {
            config: yard.map((document, index) => ({ name: `${String(index).padStart(4, '0')}.yml`, content: yaml.dump(document) })),
        }, YARD_IMAGE);
        const { id: yId } = await addApp(runtime, { package: false, image: YARD_IMAGE, name: 'yard-svc', service: app });
        await recordInstalled(app, yId);
        await tree.seed({ 'yard/yard.bundle.yml': yaml.dump(yard[0]) });
        const depot = dependentPackage('a1').configurations.filter((document) => document._hid !== DEPOT_HIDS.invoicingForm);
        packageDependentImage(runtime, 'a1', { configurations: withRequires(depot, INVOICING, requires) });
        await app.getInstallInfo(aId, []);
        await app.installApp(aId, { features: [] });
        return { app, xId, yId, aId };
    }

    /** The activation of invoicing in A, with each feature yml it writes and whether X and Y were locked then. */
    async function activateInvoicing(app: AppService, xId: string, yId: string, aId: string) {
        const lockState = (id: string): string => (app.isRunning(id) ? 'held' : 'free');
        const locks: Array<string> = [];
        const { onOperation } = recordOperations((event) => {
            if (event.status === 'done' && event.action === 'ensureFeature') {
                locks.push(`${event.target}: X ${lockState(xId)}, Y ${lockState(yId)}`);
            }
        });
        const announced = appStates().length;
        const activation = await activateFeatures(app, aId, [INVOICING], onOperation);
        return { activation, locks, announced: appStates().slice(announced) };
    }

    it('switches on X once with what A and Y need, holds the lock of each app until its part is done, and answers one entry per app', async () => {
        const { app, xId, yId, aId } = await threeApps('v1', { bundle: SAFETY, feature: TRACKING, label: 'Tracking' });

        const review = await app.getFeatureInfo(aId, [INVOICING]);
        expect(review.alsoActivates?.map((activation) => activation.app)).toEqual([xId, yId]);
        const { activation, locks, announced } = await activateInvoicing(app, xId, yId, aId);

        expect(activation).toEqual({ activated: [INVOICING, LEDGER], alsoActivated: [{ app: xId, features: [TRACKING, BILLING] }, { app: yId, features: [GATE] }] });
        expect(locks).toEqual(['tracking: X held, Y held', 'billing: X held, Y held', 'gate: X free, Y held', 'ledger: X free, Y free', 'invoicing: X free, Y free']);
        expect(announced.filter((id) => id === xId)).toHaveLength(1);
        expect({ x: app.isRunning(xId), y: app.isRunning(yId) }).toEqual({ x: false, y: false });
    });

    // Customs and billing need nothing of each other, so X comes in two parts. The review and the
    // logs still name X once, with what both parts switch on.
    it('holds the lock of an app in two parts until its last part is done, and answers it once with the features of both', async () => {
        const { app, xId, yId, aId } = await threeApps('v2', { bundle: SAFETY, feature: CUSTOMS, label: 'Customs' });

        const review = await app.getFeatureInfo(aId, [INVOICING]);
        expect((review.alsoActivates ?? []).map((entry) => ({
            app: entry.app,
            neededBy: entry.neededBy,
            selected: entry.features.filter((feature) => feature.selected).map((feature) => feature.name),
        }))).toEqual([
            { app: xId, neededBy: [INVOICING, GATE], selected: ['tracking', 'billing', 'customs'] },
            { app: yId, neededBy: [INVOICING], selected: ['gate'] },
        ]);
        const [ofX] = review.alsoActivates ?? [];
        expect(ofX?.changes).toHaveLength(ofX?.configurations.length ?? -1);
        // A document both parts apply alike is listed once.
        const listed = (ofX?.configurations ?? []).map((document) => JSON.stringify(document));
        expect(new Set(listed).size).toBe(listed.length);
        const { activation, locks, announced } = await activateInvoicing(app, xId, yId, aId);
        expect(systemLog.filter((line) => line.startsWith('Switched on'))).toEqual([
            'Switched on "customs", "tracking", "billing" of "Safety net", which the activation of "Depot" needs.',
            'Switched on "gate" of "Yard", which the activation of "Depot" needs.',
        ]);

        expect(activation).toEqual({ activated: [INVOICING, LEDGER], alsoActivated: [{ app: xId, features: [CUSTOMS, TRACKING, BILLING] }, { app: yId, features: [GATE] }] });
        expect(locks).toEqual([
            'customs: X held, Y held', 'tracking: X held, Y held', 'billing: X held, Y held', 'gate: X free, Y held', 'ledger: X free, Y free', 'invoicing: X free, Y free',
        ]);
        expect(announced.filter((id) => id === xId)).toHaveLength(1);
        expect({ x: app.isRunning(xId), y: app.isRunning(yId) }).toEqual({ x: false, y: false });
    });

    // Gate comes first in what invoicing requires, so X comes in two parts with Y between them:
    // tracking and billing, then gate, then customs. A break in Y's part ends the run. X's first
    // part is in the tree, so open pages of X load again too.
    it('announces an app whose first part is done when a part between its parts breaks', async () => {
        const needsCustoms: IRequirement = { bundle: SAFETY, feature: CUSTOMS, label: 'Customs' };
        const { app, xId, yId, aId } = await threeApps('v2', needsCustoms, [NEEDS_GATE, needsCustoms, NEEDS_LEDGER]);
        const onOperation: MigrationProgress = (event) => {
            if (event.status === 'done' && event.action === 'ensureFeature' && event.target === 'gate') {
                throw new Error('broken on purpose');
            }
        };
        const before = appStates().length;

        await expect(activateFeatures(app, aId, [INVOICING], onOperation)).rejects.toThrow('"Yard" was switched on only in part: reapply "Yard", then run this again');

        const files = await tree.files();
        expect([...files.keys()].filter((path) => path.startsWith('safety/features/') && path.endsWith('.feature.yml')).sort())
            .toEqual(['safety/features/billing/billing.feature.yml', 'safety/features/tracking/tracking.feature.yml']);
        expect(appStates().slice(before).sort()).toEqual([xId, yId].sort());
        expect(systemLog.filter((line) => line.startsWith('Switched on'))).toEqual(['Switched on "tracking", "billing" of "Safety net", which the activation of "Depot" needs.']);
        expect({ x: app.isRunning(xId), y: app.isRunning(yId) }).toEqual({ x: false, y: false });
    });
});
