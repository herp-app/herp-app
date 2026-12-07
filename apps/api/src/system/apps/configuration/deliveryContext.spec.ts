import { fixtureHid } from '../../../../test/configTree/configTree.js';
import { BILLING, MASTERDATA, SAFETY, TRACKING, featurePackage } from '../../../../test/delivery/featurePackage.js';
import { selectDelivery, type IDeliveryInstance } from '../../features/deliverySelection.js';
import type { IDeliveryUnit } from '../../features/deliveryUnits.js';
import type { IAppInstallation } from '../package/consent.js';
import type { ICoActivation, IDeliveryContext, IDeliveryPlan, IOtherAppPackage, IOtherAppRecord, IRefusedPackage, IUnitScope } from './deliveryContext.js';

/**
 * @file The contract of a delivery across apps (deliveryContext.ts), held by the type check only,
 * with a small context and a plan of its own: no code of the core runs in its rows. The context
 * reads the instance however often a plan asks, lists the apps of a bundle without waiting, and
 * answers the consented package of an app or the line that refuses it. A plan carries the
 * selection of the runner, the activations of other apps it needs first, each with its own plan,
 * and the unit scope. The real context (deliveryContextOf) is tested in coActivation.spec.ts.
 */

/** The app that runs: the safety app of the feature package. */
const SAFETY_APP = fixtureHid('App', 'app');

/** Another app, whose manifest names the masterdata bundle. */
const MASTERDATA_APP = 'App.6b0fc437e1f4d3e2888a8b42';

/** A third app on the masterdata bundle that was added but never installed. */
const ADDED_APP = 'App.6b0fc4509c159f48f0b56dca';

const MASTERDATA_RECORD: IOtherAppRecord = { hid: MASTERDATA_APP, label: 'Masterdata', bundle: MASTERDATA, installed: true };

/** The package of the other app as its consent covers it. */
const MASTERDATA_PACKAGE: IAppInstallation = { configurations: [{ type: 'bundle', name: 'masterdata' }], permissions: [] };

/** An instance that holds nothing and knows no app. */
const EMPTY_INSTANCE: IDeliveryInstance = { featureYmls: [], live: new Set<string>(), documents: [], isSystem: () => false, appsOfBundle: () => [] };

/** A context of this spec over the given apps, with a counter of the instance reads. */
function contextOf(apps: ReadonlyArray<IOtherAppRecord>): { context: IDeliveryContext; reads: () => number } {
    let reads = 0;
    let read: Promise<IDeliveryInstance> | undefined;
    const context: IDeliveryContext = {
        runner: SAFETY_APP,
        instance: () => {
            if (read === undefined) {
                reads += 1;
                read = Promise.resolve(EMPTY_INSTANCE);
            }
            return read;
        },
        appsOfBundle: (bundle) => apps.filter((app) => app.bundle === bundle && app.hid !== SAFETY_APP),
        consentedPackage: async (app): Promise<IOtherAppPackage | IRefusedPackage> => (
            app.installed ? { app, version: '0.1.0', installation: MASTERDATA_PACKAGE } : { refused: `"${app.label}" is not installed` }
        ),
    };
    return { context, reads: () => reads };
}

/** A unit as the scope keys it. */
function keyOf(unit: IDeliveryUnit): string {
    return `${unit.bundle}|${unit.feature ?? ''}`;
}

/** The scope of an install of the safety package: billing may reach tracking, every unit its own core. The strict lines refuse it. */
const SCOPE: IUnitScope = {
    ownBundle: SAFETY,
    unitOf: (hid) => (hid === TRACKING || hid === BILLING ? { bundle: SAFETY, feature: hid } : hid === SAFETY ? { bundle: SAFETY } : undefined),
    allowedUnits: (unit) => new Set([keyOf(unit), keyOf({ bundle: unit.bundle }), ...unit.feature === BILLING ? [keyOf({ bundle: SAFETY, feature: TRACKING })] : []]),
    unitName: (unit) => (unit.feature === undefined ? 'the core of "safety"' : `feature ${JSON.stringify(unit.feature === TRACKING ? 'tracking' : 'billing')}`),
    coDelivered: [],
    strictRefuses: true,
};

// @ts-expect-error appsOfBundle answers at once: a run try-locks its candidates and never waits.
const waiting: IDeliveryContext = { ...contextOf([]).context, appsOfBundle: async () => [] };

describe('the contract of a delivery across apps', () => {
    it('type-checks a context that reads the instance, lists the apps of a bundle and answers a package or a refusal', async () => {
        const runner: IOtherAppRecord = { hid: SAFETY_APP, label: 'Safety net', bundle: MASTERDATA, installed: true };
        const { context, reads } = contextOf([MASTERDATA_RECORD, runner, { ...MASTERDATA_RECORD, hid: ADDED_APP, installed: false }]);

        await context.instance();
        await context.instance();
        const candidates = context.appsOfBundle(MASTERDATA);
        const answers = await Promise.all(candidates.map((app) => context.consentedPackage(app)));

        expect(reads()).toBe(1);
        expect(candidates.map((app) => app.hid)).toEqual([MASTERDATA_APP, ADDED_APP]);
        expect(answers.map((answer) => ('refused' in answer ? answer.refused : `${answer.app.label} ${answer.version}`))).toEqual(['Masterdata 0.1.0', '"Masterdata" is not installed']);
        expect(waiting.runner).toBe(SAFETY_APP);
    });

    it('type-checks a plan with the activation of another app it needs first, and the unit scope', () => {
        const instance = EMPTY_INSTANCE;
        const masterdataPlan: IDeliveryPlan = {
            ...selectDelivery({ configurations: [], ownBundle: MASTERDATA, run: 'activate', chosen: [], instance }),
            coActivations: [],
            scope: { ...SCOPE, ownBundle: MASTERDATA },
        };
        const coActivation: ICoActivation = {
            app: MASTERDATA_APP, label: 'Masterdata', version: '0.1.0', bundle: MASTERDATA, installation: MASTERDATA_PACKAGE, plan: masterdataPlan, neededBy: [TRACKING],
        };
        const plan: IDeliveryPlan = {
            ...selectDelivery({ configurations: featurePackage('v1').configurations, ownBundle: SAFETY, run: 'install', chosen: [BILLING], instance }),
            coActivations: [coActivation],
            scope: SCOPE,
        };

        expect(plan.coActivations.map((activation) => `${activation.label} for ${activation.neededBy.join(', ')}: ${activation.plan.scope.ownBundle}`)).toEqual([`Masterdata for ${TRACKING}: ${MASTERDATA}`]);
        expect(plan.scope.allowedUnits({ bundle: SAFETY, feature: BILLING }).has(keyOf({ bundle: SAFETY, feature: TRACKING }))).toBe(true);
        expect(plan.scope.allowedUnits({ bundle: SAFETY }).has(keyOf({ bundle: SAFETY, feature: TRACKING }))).toBe(false);
        expect([plan.scope.unitOf(TRACKING), plan.scope.unitName({ bundle: SAFETY, feature: TRACKING })]).toEqual([{ bundle: SAFETY, feature: TRACKING }, 'feature "tracking"']);
    });
});
