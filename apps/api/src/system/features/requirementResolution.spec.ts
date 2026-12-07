import * as yaml from 'js-yaml';
import type { IAppReviewRequirement } from 'herp-types';
import { fixtureHid } from '../../../test/configTree/configTree.js';
import {
    CUSTOMS_DESK, DEPOT, DEPOT_APP_HID, INVOICING, LEDGER, MASTERDATA_FEATURE, SHARER_APP_HID, WAREHOUSE, dependentPackage,
} from '../../../test/delivery/dependentPackage.js';
import { BILLING, CUSTOMS, MASTERDATA, SAFETY, TRACKING, featurePackage, masterdataSeed, withRequires } from '../../../test/delivery/featurePackage.js';
import { featureStatesOf, liveKey, type DeliveryRun } from './deliverySelection.js';
import { UnitNames, deliveryUnitsOf, type DeliveredDocument } from './deliveryUnits.js';
import {
    resolveRequirements, type ForeignResolution, type IBundleApp, type IRequirementInstance, type IRequirementResolution,
} from './requirementResolution.js';

/**
 * @file Specs of the resolution of `requires` (requirementResolution.ts). From every root a walk
 * follows what the units require. An own feature that is off joins the run with the units that
 * require it (requiredBy). A reapply switches nothing on, and an own feature marked deleted
 * refuses. A requirement on another app is judged from the instance alone: installed, a bundle the
 * instance does not have, a feature marked deleted or of another bundle (also for a core entry that
 * names a feature of the tree under the core's own bundle), no installed app of the bundle (the own
 * bundle or another), or a feature another installed app may deliver (otherApp, a need for the
 * plan). A reapply and a reconcile never switch on a feature of another app. A refused requirement
 * refuses the run when an explicit root reaches it (the cores, the installed and the chosen
 * features). An auto root (on by default, or already there) that reaches it stays off, with what
 * only it pulls in (withheld), and its entry of what it pulls in carries that refusal, also from
 * further down. A feature that stays off shows its states without pulling or refusing, and
 * without the answers of the plan. The second pass gets what the plan resolved for the needs on
 * other apps, and the units another app of the run brings, which count before the instance is
 * asked. A transient refusal of the plan (the other app is busy) refuses the run whatever root
 * reaches it: an auto root does not stay off for it, and the resolution names its lines
 * (transient). A lasting line that such a refusal brings along still leaves an auto root off.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
/** The safety app, as the instance lists it for its bundle. */
const X_APP = fixtureHid('App', 'app');
/** A feature of the bundle of depot that no package ships (hid from `herp-cli hid`). */
const STOCK = 'Feature.6b0fefdd7ce4da956dc1dbb9';
const TRACKING_YML = 'safety/features/tracking/tracking.feature.yml';
const BILLING_YML = 'safety/features/billing/billing.feature.yml';

/** The safety app installed, and added but not installed. */
const X_INSTALLED: IBundleApp = { hid: X_APP, label: 'Safety net', installed: true };
const X_ADDED: IBundleApp = { hid: X_APP, label: 'Safety net', installed: false };

/** The documents of the tree whose names the lines use: the bundles safety and masterdata. */
const TREE_NAMES: ReadonlyArray<DeliveredDocument> = [
    ...featurePackage('v1').configurations,
    ...Object.values(masterdataSeed()).map((content) => yaml.load(content) as DeliveredDocument),
];

/** A feature yml in the tree: live unless marked deleted. */
interface IYml {
    hid: string;
    bundle: string;
    deleted?: boolean;
    path?: string;
}

interface IInstanceOptions {
    /** The bundles whose yml lies live. */
    bundles?: ReadonlyArray<string>;
    features?: ReadonlyArray<IYml>;
    /** The apps whose manifest names a bundle, by bundle. */
    apps?: Readonly<Record<string, ReadonlyArray<IBundleApp>>>;
}

/** An instance as the resolution reads it. The system bundle is a system object. */
function instanceOf(options: IInstanceOptions = {}): IRequirementInstance {
    return {
        featureYmls: (options.features ?? []).map((yml) => ({ hid: yml.hid, bundle: yml.bundle, deleted: yml.deleted === true, path: yml.path ?? `${yml.hid}.feature.yml` })),
        live: new Set((options.bundles ?? []).map((bundle) => liveKey(bundle, undefined))),
        isSystem: (hid) => hid === SYSTEM_BUNDLE,
        appsOfBundle: (bundle) => options.apps?.[bundle] ?? [],
    };
}

/** The instance of a depot run: safety installed with tracking and billing, next to masterdata. */
function safetyInstalled(options: IInstanceOptions = {}): IRequirementInstance {
    return instanceOf({
        bundles: [SAFETY, MASTERDATA, ...options.bundles ?? []],
        features: [{ hid: TRACKING, bundle: SAFETY }, { hid: BILLING, bundle: SAFETY }, ...options.features ?? []],
        apps: { [SAFETY]: [X_INSTALLED], ...options.apps },
    });
}

interface IResolveOptions {
    configurations?: ReadonlyArray<DeliveredDocument>;
    ownBundle?: string;
    run?: DeliveryRun;
    explicit?: ReadonlyArray<string>;
    auto?: ReadonlyArray<string>;
    instance?: IRequirementInstance;
    foreign?: ReadonlyMap<string, ForeignResolution>;
}

/** The resolution of a run of depot (a1 by default) on an instance with safety installed. */
function resolve(options: IResolveOptions = {}): IRequirementResolution {
    const configurations = options.configurations ?? dependentPackage('a1').configurations;
    const ownBundle = options.ownBundle ?? DEPOT;
    const instance = options.instance ?? safetyInstalled();
    const states = featureStatesOf(configurations, deliveryUnitsOf(configurations, ownBundle).entries, instance);
    return resolveRequirements({
        configurations,
        ownBundle,
        states,
        roots: { explicit: options.explicit ?? [], auto: options.auto ?? [] },
        run: options.run ?? 'install',
        instance,
        names: new UnitNames(configurations, TREE_NAMES),
        ...options.foreign === undefined ? {} : { foreign: options.foreign },
    });
}

/** The resolution of a run of safety (v1 by default). */
function resolveSafety(options: IResolveOptions = {}): IRequirementResolution {
    return resolve({ configurations: featurePackage('v1').configurations, ownBundle: SAFETY, instance: instanceOf({ bundles: [MASTERDATA] }), ...options });
}

/** What a resolution switches on and why, sorted where the order means nothing. */
function outcomeOf(resolution: IRequirementResolution): Record<string, unknown> {
    return {
        on: [...resolution.on].sort(),
        requiredBy: Object.fromEntries(resolution.requiredBy),
        withheld: [...resolution.withheld].sort(),
        problems: resolution.problems,
    };
}

/** The resolved entries of a unit by the hid of its yml. */
function entriesOf(resolution: IRequirementResolution, unit: string): Array<IAppReviewRequirement> | undefined {
    return resolution.entryStates.get(unit);
}

const NEEDS_BILLING = { bundle: SAFETY, feature: BILLING, label: 'Billing' };
const NEEDS_LEDGER = { bundle: DEPOT, feature: LEDGER, label: 'Ledger' };
const NEEDS_SAFETY = { bundle: SAFETY, label: 'Safety net' };
const NEEDS_MASTERDATA = { bundle: MASTERDATA, label: 'Masterdata' };

const LINES = {
    coreLacksSafety: `the core of "depot" needs "Safety net" (${SAFETY}), which this instance does not have — install "Safety net" first`,
    invoicingLacksSafety: `feature "invoicing" needs "Billing" (${SAFETY}), which this instance does not have — install "Billing" first`,
    trackingLacksMasterdata: `feature "tracking" needs "Masterdata" (${MASTERDATA}), which this instance does not have — install "Masterdata" first`,
    coreLacksWarehouse: `the core of "depot" needs "Warehouse" (${WAREHOUSE}), which this instance does not have — install "Warehouse" first`,
    billingMarkedDeleted: `feature "invoicing" needs feature "Billing" of "safety", which lies marked deleted in ${BILLING_YML} — remove the file or the flag first`,
    billingUnderSafety: 'feature "invoicing" requires feature "Billing" under bundle "safety", but it belongs to "masterdata" — name the bundle the feature belongs to',
    noAppDeliversMasterdata: 'feature "invoicing" needs feature "Catalog" of "masterdata", which is not installed, and no installed app delivers bundle "masterdata" — there is no package to switch it on from',
    stockNotDelivered: 'feature "invoicing" needs feature "Stock" of its bundle "depot", which this package does not deliver',
    reapplySwitchesOnNoOtherApp: 'feature "invoicing" needs feature "Billing" of app "Safety net", which is not installed — a reapply switches on no feature of another app: switch it on in "Safety net" first',
    reconcileSwitchesOnNoOtherApp: 'feature "invoicing" needs feature "Billing" of app "Safety net", which is not installed — a reconcile switches on no feature of another app: switch it on in "Safety net" first',
    reapplySwitchesNothingOn: 'feature "invoicing" needs feature "Ledger", which is not installed — a reapply switches nothing on: activate "Ledger" first',
    trackingMarkedDeleted: `feature "billing" needs feature "Tracking", which lies marked deleted in ${TRACKING_YML} — remove the file or the flag first`,
    coreNeedsOwnFeature: 'the core of "depot" requires feature "Ledger" of its own bundle — the core never builds on a feature of its bundle; move what the core needs into the core',
    ledgerUnderSafety: 'feature "invoicing" requires feature "Ledger" under bundle "safety", but it belongs to "depot" — name the bundle the feature belongs to',
} as const;

describe('resolveRequirements', () => {
    describe('the own requirements of a package', () => {
        it('switches on the own feature a delivered unit requires, with the unit that requires it', () => {
            const resolution = resolve({ explicit: [INVOICING] });

            expect(outcomeOf(resolution)).toEqual({ on: [INVOICING, LEDGER].sort(), requiredBy: { [LEDGER]: [INVOICING] }, withheld: [], problems: [] });
            expect(entriesOf(resolution, INVOICING)).toEqual([{ ...NEEDS_BILLING, state: 'installed' }, { ...NEEDS_LEDGER, state: 'activatesAlso' }]);
            expect(entriesOf(resolution, DEPOT)).toEqual([{ ...NEEDS_SAFETY, state: 'installed' }]);
            expect(entriesOf(resolution, LEDGER)).toEqual([]);
            expect(resolution.foreignNeeds).toEqual([]);
        });

        it('follows a chain of own requirements, and names every unit that requires a feature', () => {
            const chain = resolveSafety({ configurations: featurePackage('v2', { trackingNeedsCustoms: true }).configurations, explicit: [BILLING] });
            expect(outcomeOf(chain)).toEqual({ on: [BILLING, TRACKING, CUSTOMS].sort(), requiredBy: { [TRACKING]: [BILLING], [CUSTOMS]: [TRACKING] }, withheld: [], problems: [] });
            expect(entriesOf(chain, TRACKING)).toEqual([{ ...NEEDS_MASTERDATA, state: 'installed' }, { bundle: SAFETY, feature: CUSTOMS, label: 'Customs', state: 'activatesAlso' }]);

            const twice = resolve({
                configurations: withRequires(dependentPackage('a1').configurations, CUSTOMS_DESK, [NEEDS_LEDGER]),
                explicit: [INVOICING, CUSTOMS_DESK],
            });
            expect(twice.requiredBy).toEqual(new Map([[LEDGER, [INVOICING, CUSTOMS_DESK]]]));
            expect(entriesOf(twice, CUSTOMS_DESK)).toEqual([{ ...NEEDS_LEDGER, state: 'activatesAlso' }]);
        });

        it('takes a required feature that is on by itself for delivered, with no requiredBy', () => {
            const chosen = resolve({ explicit: [INVOICING, LEDGER] });
            expect(outcomeOf(chosen)).toEqual({ on: [INVOICING, LEDGER].sort(), requiredBy: {}, withheld: [], problems: [] });
            expect(entriesOf(chosen, INVOICING)).toEqual([{ ...NEEDS_BILLING, state: 'installed' }, { ...NEEDS_LEDGER, state: 'delivered' }]);

            // An auto root that an explicit root reaches is on by itself as well.
            const auto = resolve({ explicit: [INVOICING], auto: [LEDGER] });
            expect(outcomeOf(auto)).toEqual({ on: [INVOICING, LEDGER].sort(), requiredBy: {}, withheld: [], problems: [] });
        });

        it('switches nothing on at a reapply, and lets an installed requirement pass', () => {
            const installed = (features: ReadonlyArray<string>): IRequirementInstance => safetyInstalled({ features: features.map((hid) => ({ hid, bundle: DEPOT })) });

            const refused = resolve({ run: 'reapply', explicit: [INVOICING], instance: installed([INVOICING]) });
            expect(outcomeOf(refused)).toEqual({ on: [INVOICING], requiredBy: {}, withheld: [], problems: [LINES.reapplySwitchesNothingOn] });
            expect(entriesOf(refused, INVOICING)?.[1]).toEqual({ ...NEEDS_LEDGER, state: 'refused', problem: LINES.reapplySwitchesNothingOn });

            const passing = resolve({ run: 'reapply', explicit: [INVOICING, LEDGER], instance: installed([INVOICING, LEDGER]) });
            expect(outcomeOf(passing)).toEqual({ on: [INVOICING, LEDGER].sort(), requiredBy: {}, withheld: [], problems: [] });
        });

        it('refuses an own requirement whose yml lies marked deleted', () => {
            const resolution = resolveSafety({ run: 'update', explicit: [BILLING], instance: instanceOf({ bundles: [MASTERDATA], features: [{ hid: TRACKING, bundle: SAFETY, deleted: true, path: TRACKING_YML }] }) });

            expect(outcomeOf(resolution)).toEqual({ on: [BILLING], requiredBy: {}, withheld: [], problems: [LINES.trackingMarkedDeleted] });
            expect(entriesOf(resolution, BILLING)).toEqual([{ bundle: SAFETY, feature: TRACKING, label: 'Tracking', state: 'refused', problem: LINES.trackingMarkedDeleted }]);
        });

        it('leaves the core requiring its own feature and a feature named under another bundle to the graph, and switches neither on', () => {
            const core = resolve({ configurations: withRequires(dependentPackage('a1').configurations, DEPOT, [NEEDS_SAFETY, NEEDS_LEDGER]) });
            expect(outcomeOf(core)).toEqual({ on: [], requiredBy: {}, withheld: [], problems: [] });
            expect(entriesOf(core, DEPOT)).toEqual([{ ...NEEDS_SAFETY, state: 'installed' }, { ...NEEDS_LEDGER, state: 'refused', problem: LINES.coreNeedsOwnFeature }]);

            const wrongBundle = resolve({
                configurations: withRequires(dependentPackage('a1').configurations, INVOICING, [NEEDS_BILLING, { bundle: SAFETY, feature: LEDGER, label: 'Ledger' }]),
                explicit: [INVOICING],
            });
            expect(outcomeOf(wrongBundle)).toEqual({ on: [INVOICING], requiredBy: {}, withheld: [], problems: [] });
            expect(entriesOf(wrongBundle, INVOICING)?.[1]).toEqual({ bundle: SAFETY, feature: LEDGER, label: 'Ledger', state: 'refused', problem: LINES.ledgerUnderSafety });
        });

        // The core names billing under its own bundle, but billing's yml lies live in safety: a
        // feature of another bundle, which refuses, not the core building on its own feature.
        it('refuses a core entry that names a feature of the tree under its own bundle as a feature of another bundle', () => {
            const needsBilling = { bundle: DEPOT, feature: BILLING, label: 'Billing' };
            const resolution = resolve({ configurations: withRequires(dependentPackage('a1').configurations, DEPOT, [NEEDS_SAFETY, needsBilling]) });
            const line = 'the core of "depot" requires feature "Billing" under bundle "depot", but it belongs to "safety" — name the bundle the feature belongs to';

            expect(outcomeOf(resolution)).toEqual({ on: [], requiredBy: {}, withheld: [], problems: [line] });
            expect(entriesOf(resolution, DEPOT)?.[1]).toEqual({ ...needsBilling, state: 'refused', problem: line });
        });
    });

    describe('explicit and auto roots', () => {
        it('leaves an auto root off when a requirement of it cannot be met, with the refused entry', () => {
            const resolution = resolveSafety({ auto: [TRACKING], instance: instanceOf() });

            expect(outcomeOf(resolution)).toEqual({ on: [], requiredBy: {}, withheld: [TRACKING], problems: [] });
            expect(entriesOf(resolution, TRACKING)).toEqual([{ ...NEEDS_MASTERDATA, state: 'refused', problem: LINES.trackingLacksMasterdata }]);
        });

        it('leaves off what only a withheld auto root pulls in, keeps another auto root on, and shows the refusal on the root', () => {
            const resolution = resolveSafety({ configurations: featurePackage('v2').configurations, auto: [BILLING, CUSTOMS], instance: instanceOf() });

            expect(outcomeOf(resolution)).toEqual({ on: [CUSTOMS], requiredBy: {}, withheld: [BILLING], problems: [] });
            // The root that stays off shows why: its entry of what it pulls in carries the refusal met there.
            expect(entriesOf(resolution, BILLING)).toEqual([{ bundle: SAFETY, feature: TRACKING, label: 'Tracking', state: 'refused', problem: LINES.trackingLacksMasterdata }]);
            expect(entriesOf(resolution, TRACKING)).toEqual([{ ...NEEDS_MASTERDATA, state: 'refused', problem: LINES.trackingLacksMasterdata }]);
        });

        it('shows the refusal on the entry of a withheld auto root also when it lies two features further down', () => {
            const configurations = withRequires(featurePackage('v2').configurations, CUSTOMS, [{ bundle: SAFETY, feature: BILLING, label: 'Billing' }]);
            const resolution = resolveSafety({ configurations, auto: [CUSTOMS], instance: instanceOf() });

            expect(outcomeOf(resolution)).toEqual({ on: [], requiredBy: {}, withheld: [CUSTOMS], problems: [] });
            expect(entriesOf(resolution, CUSTOMS)).toEqual([{ bundle: SAFETY, feature: BILLING, label: 'Billing', state: 'refused', problem: LINES.trackingLacksMasterdata }]);
            // What only the root pulls in stays off and shows its entries as a feature that stays off.
            expect(entriesOf(resolution, BILLING)).toEqual([{ bundle: SAFETY, feature: TRACKING, label: 'Tracking', state: 'activatesAlso' }]);
        });

        it('refuses an explicit root whose requirement cannot be met, and an auto root an explicit root reaches', () => {
            expect(outcomeOf(resolveSafety({ explicit: [TRACKING], instance: instanceOf() })))
                .toEqual({ on: [TRACKING], requiredBy: {}, withheld: [], problems: [LINES.trackingLacksMasterdata] });
            expect(outcomeOf(resolveSafety({ explicit: [BILLING], auto: [TRACKING], instance: instanceOf() })))
                .toEqual({ on: [BILLING, TRACKING].sort(), requiredBy: {}, withheld: [], problems: [LINES.trackingLacksMasterdata] });
        });

        it('takes every core for an explicit root, and names the lines of the cores first', () => {
            expect(outcomeOf(resolve({ configurations: dependentPackage('a1', 'withMissingBundle').configurations })))
                .toEqual({ on: [], requiredBy: {}, withheld: [], problems: [LINES.coreLacksWarehouse] });

            const resolution = resolve({ explicit: [INVOICING], instance: instanceOf({ bundles: [MASTERDATA] }) });
            expect(resolution.problems).toEqual([LINES.coreLacksSafety, LINES.invoicingLacksSafety]);
        });
    });

    describe('a requirement on a unit of another app, judged from the instance', () => {
        it('counts a core whose bundle is present, the system bundle and a feature whose yml lies live in its bundle as installed', () => {
            const configurations = withRequires(dependentPackage('a1').configurations, INVOICING, [NEEDS_BILLING, NEEDS_LEDGER, { bundle: SYSTEM_BUNDLE, label: 'System' }]);
            const resolution = resolve({ configurations, explicit: [INVOICING] });

            expect(resolution.problems).toEqual([]);
            expect(entriesOf(resolution, INVOICING)).toEqual([
                { ...NEEDS_BILLING, state: 'installed' }, { ...NEEDS_LEDGER, state: 'activatesAlso' }, { bundle: SYSTEM_BUNDLE, label: 'System', state: 'installed' },
            ]);
        });

        it('refuses a feature whose yml lies only marked deleted, and one whose yml lies in another bundle', () => {
            const deleted = resolve({ explicit: [INVOICING], instance: instanceOf({ bundles: [SAFETY], features: [{ hid: BILLING, bundle: SAFETY, deleted: true, path: BILLING_YML }], apps: { [SAFETY]: [X_INSTALLED] } }) });
            expect(deleted.problems).toEqual([LINES.billingMarkedDeleted]);

            const elsewhere = resolve({ explicit: [INVOICING], instance: instanceOf({ bundles: [SAFETY, MASTERDATA], features: [{ hid: BILLING, bundle: MASTERDATA }] }) });
            expect(elsewhere.problems).toEqual([LINES.billingUnderSafety]);
            expect(entriesOf(elsewhere, INVOICING)?.[0]).toEqual({ ...NEEDS_BILLING, state: 'refused', problem: LINES.billingUnderSafety });
        });

        it('leaves a feature an installed app of its bundle may deliver to the plan, once per feature with every unit that needs it', () => {
            const configurations = withRequires(dependentPackage('a1').configurations, CUSTOMS_DESK, [NEEDS_BILLING]);
            const resolution = resolve({ configurations, explicit: [INVOICING, CUSTOMS_DESK], instance: instanceOf({ bundles: [SAFETY], apps: { [SAFETY]: [X_INSTALLED] } }) });

            expect(outcomeOf(resolution)).toEqual({ on: [INVOICING, LEDGER, CUSTOMS_DESK].sort(), requiredBy: { [LEDGER]: [INVOICING] }, withheld: [], problems: [] });
            expect(entriesOf(resolution, INVOICING)?.[0]).toEqual({ ...NEEDS_BILLING, state: 'otherApp' });
            expect(resolution.foreignNeeds).toEqual([{ bundle: SAFETY, feature: BILLING, label: 'Billing', requiredBy: [INVOICING, CUSTOMS_DESK] }]);
        });

        it('refuses a feature of a bundle no installed app delivers, and names an app of it that is not installed', () => {
            const configurations = dependentPackage('a1', 'withAppLessFeature').configurations;

            expect(resolve({ configurations, explicit: [INVOICING] }).problems).toEqual([LINES.noAppDeliversMasterdata]);
            const added = resolve({ configurations, explicit: [INVOICING], instance: safetyInstalled({ apps: { [MASTERDATA]: [{ hid: SHARER_APP_HID, label: 'Masterdata app', installed: false }] } }) });
            expect(added.problems).toEqual([`${LINES.noAppDeliversMasterdata} — install "Masterdata app" first`]);
            expect(entriesOf(added, INVOICING)?.[2]).toEqual({ bundle: MASTERDATA, feature: MASTERDATA_FEATURE, label: 'Catalog', state: 'refused', problem: `${LINES.noAppDeliversMasterdata} — install "Masterdata app" first` });
        });

        it('refuses a feature of its own bundle the package does not deliver, unless another installed app of the bundle may', () => {
            const configurations = withRequires(dependentPackage('a1').configurations, INVOICING, [NEEDS_BILLING, { bundle: DEPOT, feature: STOCK, label: 'Stock' }]);

            expect(resolve({ configurations, explicit: [INVOICING] }).problems).toEqual([LINES.stockNotDelivered]);
            const shared = resolve({ configurations, explicit: [INVOICING], instance: safetyInstalled({ apps: { [DEPOT]: [{ hid: SHARER_APP_HID, label: 'Sharer', installed: true }] } }) });
            expect(shared.problems).toEqual([]);
            expect(shared.foreignNeeds).toEqual([{ bundle: DEPOT, feature: STOCK, label: 'Stock', requiredBy: [INVOICING] }]);
        });

        it('never switches on a feature of another app at a reapply or a reconcile, and a reconcile still pulls in own features', () => {
            const noBilling = (features: ReadonlyArray<string>): IRequirementInstance => instanceOf({ bundles: [SAFETY], features: features.map((hid) => ({ hid, bundle: DEPOT })), apps: { [SAFETY]: [X_INSTALLED] } });

            for (const run of ['reconcileInstall', 'reconcileUpdate'] as const) {
                const resolution = resolve({ run, explicit: [INVOICING], instance: noBilling([INVOICING]) });
                expect({ run, outcome: outcomeOf(resolution) }).toEqual({ run, outcome: { on: [INVOICING, LEDGER].sort(), requiredBy: { [LEDGER]: [INVOICING] }, withheld: [], problems: [LINES.reconcileSwitchesOnNoOtherApp] } });
                expect(resolution.foreignNeeds).toEqual([]);
            }
            expect(resolve({ run: 'reapply', explicit: [INVOICING, LEDGER], instance: noBilling([INVOICING, LEDGER]) }).problems).toEqual([LINES.reapplySwitchesOnNoOtherApp]);
            // An auto root stays off instead.
            expect(outcomeOf(resolve({ run: 'reconcileUpdate', auto: [INVOICING], instance: noBilling([]) })))
                .toEqual({ on: [], requiredBy: {}, withheld: [INVOICING], problems: [] });
        });
    });

    it('shows the states of a feature that stays off, without switching anything on, refusing, or asking another app', () => {
        const configurations = withRequires(dependentPackage('a1').configurations, CUSTOMS_DESK, [{ bundle: WAREHOUSE, label: 'Warehouse' }]);
        const resolution = resolve({ configurations, instance: instanceOf({ bundles: [SAFETY], apps: { [SAFETY]: [X_INSTALLED] } }) });

        expect(outcomeOf(resolution)).toEqual({ on: [], requiredBy: {}, withheld: [], problems: [] });
        expect(resolution.foreignNeeds).toEqual([]);
        expect(entriesOf(resolution, INVOICING)).toEqual([{ ...NEEDS_BILLING, state: 'otherApp' }, { ...NEEDS_LEDGER, state: 'activatesAlso' }]);
        expect(entriesOf(resolution, CUSTOMS_DESK)).toEqual([
            { bundle: WAREHOUSE, label: 'Warehouse', state: 'refused', problem: `feature "customsDesk" needs "Warehouse" (${WAREHOUSE}), which this instance does not have — install "Warehouse" first` },
        ]);

        // A reapply would refuse both entries of invoicing if it delivered invoicing: it shows them instead.
        const reapply = resolve({ run: 'reapply', configurations, instance: instanceOf({ bundles: [SAFETY], apps: { [SAFETY]: [X_INSTALLED] } }) });
        expect(reapply.problems).toEqual([]);
        expect(entriesOf(reapply, INVOICING)).toEqual([{ ...NEEDS_BILLING, state: 'otherApp' }, { ...NEEDS_LEDGER, state: 'activatesAlso' }]);
    });

    describe('the second pass, with what the plan resolved for the needs on other apps', () => {
        const otherApp = (): IRequirementInstance => instanceOf({ bundles: [SAFETY], apps: { [SAFETY]: [X_INSTALLED] } });
        const noLongerMatches = (unit: string, feature: string): string => `${unit} needs feature ${feature} of app "Safety net", whose package no longer matches what was installed — update "Safety net" first (version 1.2.0 is waiting)`;

        it('takes a feature the plan switches on in another app for coActivated, with that app', () => {
            const resolution = resolve({ explicit: [INVOICING], instance: otherApp(), foreign: new Map<string, ForeignResolution>([[`${SAFETY}|${BILLING}`, { state: 'coActivated', app: X_APP }]]) });

            expect(resolution.problems).toEqual([]);
            expect(resolution.foreignNeeds).toEqual([]);
            expect(entriesOf(resolution, INVOICING)?.[0]).toEqual({ ...NEEDS_BILLING, state: 'coActivated', app: X_APP });
        });

        it('refuses the need of an explicit root with the line of the plan, and leaves an auto root off', () => {
            const foreign = new Map<string, ForeignResolution>([[`${SAFETY}|${BILLING}`, { state: 'refused', lineFor: noLongerMatches }]]);
            const line = noLongerMatches('feature "invoicing"', '"Billing"');

            const explicit = resolve({ explicit: [INVOICING], instance: otherApp(), foreign });
            expect(explicit.problems).toEqual([line]);
            expect(entriesOf(explicit, INVOICING)?.[0]).toEqual({ ...NEEDS_BILLING, state: 'refused', problem: line });

            expect(outcomeOf(resolve({ auto: [INVOICING], instance: otherApp(), foreign }))).toEqual({ on: [], requiredBy: {}, withheld: [INVOICING], problems: [] });
        });

        // A busy app is transient: the same run may pass once its other run is done. So its refusal
        // refuses the run whatever root reaches it, and an auto root does not stay off for it.
        it('refuses the run with a transient refusal of the plan (a busy app) that an auto root reaches, and leaves the root on', () => {
            const busy = (): string => '"Safety net" is busy: another run of it is in flight — try again when it is done';
            const foreign = new Map<string, ForeignResolution>([[`${SAFETY}|${BILLING}`, { state: 'refused', transient: true, lineFor: busy }]]);

            const resolution = resolve({ auto: [INVOICING], instance: otherApp(), foreign });

            expect(outcomeOf(resolution)).toEqual({ on: [INVOICING, LEDGER].sort(), requiredBy: { [LEDGER]: [INVOICING] }, withheld: [], problems: [busy()] });
            expect(resolution.transient).toEqual([busy()]);
            expect(entriesOf(resolution, INVOICING)?.[0]).toEqual({ ...NEEDS_BILLING, state: 'refused', problem: busy() });
        });

        // The other refusal lasts, so the auto root stays off with it. The busy app still refuses the run.
        it('refuses the run with a transient refusal, and still leaves an auto root off that also meets a lasting one', () => {
            const busy = (): string => '"Safety net" is busy: another run of it is in flight — try again when it is done';
            const foreign = new Map<string, ForeignResolution>([[`${SAFETY}|${BILLING}`, { state: 'refused', transient: true, lineFor: busy }]]);
            const configurations = withRequires(dependentPackage('a1').configurations, INVOICING, [NEEDS_BILLING, NEEDS_LEDGER, { bundle: WAREHOUSE, label: 'Warehouse' }]);

            const resolution = resolve({ configurations, auto: [INVOICING], instance: otherApp(), foreign });

            expect(outcomeOf(resolution)).toEqual({ on: [], requiredBy: {}, withheld: [INVOICING], problems: [busy()] });
            expect(resolution.transient).toEqual([busy()]);
        });

        // The activation plan of the other app met a busy app and has a problem that lasts too. The
        // transient refusal brings that lasting line along: it still leaves an auto root off, and an
        // explicit root names both lines. Only the busy line is transient.
        it('leaves an auto root off for the lasting line a transient refusal brings along, and still refuses the run', () => {
            const busy = 'app "Safety net": "Catalog app" is busy: another run of it is in flight — try again when it is done';
            const lasting = `app "Safety net": feature "billing" needs "Warehouse" (${WAREHOUSE}), which this instance does not have — install "Warehouse" first`;
            const foreign = new Map<string, ForeignResolution>([[`${SAFETY}|${BILLING}`, { state: 'refused', transient: true, lineFor: () => busy, lastingLine: lasting }]]);

            const auto = resolve({ auto: [INVOICING], instance: otherApp(), foreign });
            expect(outcomeOf(auto)).toEqual({ on: [], requiredBy: {}, withheld: [INVOICING], problems: [busy] });
            expect(auto.transient).toEqual([busy]);
            expect(entriesOf(auto, INVOICING)?.[0]).toEqual({ ...NEEDS_BILLING, state: 'refused', problem: busy });

            const explicit = resolve({ explicit: [INVOICING], instance: otherApp(), foreign });
            expect([explicit.problems, explicit.transient]).toEqual([[busy, lasting], [busy]]);
        });

        it('names no transient line for a lasting refusal', () => {
            const foreign = new Map<string, ForeignResolution>([[`${SAFETY}|${BILLING}`, { state: 'refused', lineFor: noLongerMatches }]]);

            expect(resolve({ explicit: [INVOICING], instance: otherApp(), foreign }).transient).toEqual([]);
            expect(resolve({ auto: [INVOICING], instance: otherApp(), foreign }).transient).toEqual([]);
        });

        // A plan of another app further up the run hands in the units that run brings: the core of
        // depot at its install, and ledger. They count as coActivated with that app before the
        // instance is asked, which does not hold them yet.
        it('takes a unit another app of the run brings for coActivated, before it asks the instance', () => {
            const configurations = withRequires(featurePackage('v1').configurations, BILLING, [
                { bundle: SAFETY, feature: TRACKING, label: 'Tracking' }, NEEDS_LEDGER, { bundle: DEPOT, label: 'Depot' },
            ]);
            const foreign = new Map<string, ForeignResolution>([
                [`${DEPOT}|${LEDGER}`, { state: 'coActivated', app: DEPOT_APP_HID }],
                [`${DEPOT}|`, { state: 'coActivated', app: DEPOT_APP_HID }],
            ]);

            const resolution = resolveSafety({ configurations, run: 'activate', explicit: [BILLING], foreign });

            expect(resolution.problems).toEqual([]);
            expect(resolution.foreignNeeds).toEqual([]);
            expect(entriesOf(resolution, BILLING)).toEqual([
                { bundle: SAFETY, feature: TRACKING, label: 'Tracking', state: 'activatesAlso' },
                { ...NEEDS_LEDGER, state: 'coActivated', app: DEPOT_APP_HID },
                { bundle: DEPOT, label: 'Depot', state: 'coActivated', app: DEPOT_APP_HID },
            ]);
        });

        // The plan answers what the delivered units need. A feature that stays off shows its entry
        // without that answer: the run does nothing for it.
        it('shows a feature that stays off without the answers of the plan', () => {
            const configurations = withRequires(dependentPackage('a1').configurations, CUSTOMS_DESK, [NEEDS_BILLING]);
            const coActivated = new Map<string, ForeignResolution>([[`${SAFETY}|${BILLING}`, { state: 'coActivated', app: X_APP }]]);
            const refused = new Map<string, ForeignResolution>([[`${SAFETY}|${BILLING}`, { state: 'refused', lineFor: noLongerMatches }]]);

            for (const foreign of [coActivated, refused]) {
                const resolution = resolve({ configurations, explicit: [INVOICING], instance: otherApp(), foreign });
                expect(entriesOf(resolution, CUSTOMS_DESK)).toEqual([{ ...NEEDS_BILLING, state: 'otherApp' }]);
            }
        });

        it('leaves a need the plan did not resolve to the plan again', () => {
            const resolution = resolve({ explicit: [INVOICING], instance: otherApp(), foreign: new Map() });

            expect(entriesOf(resolution, INVOICING)?.[0]).toEqual({ ...NEEDS_BILLING, state: 'otherApp' });
            expect(resolution.foreignNeeds).toEqual([{ bundle: SAFETY, feature: BILLING, label: 'Billing', requiredBy: [INVOICING] }]);
        });
    });
});
