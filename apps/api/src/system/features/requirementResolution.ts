import type { IAppReviewRequirement, IRequirement } from 'herp-types';
import { escaped, quoted } from './deliveryMessages.js';
import type { DeliveryRun, IFeatureStateOf, IFeatureYmlInTree } from './deliverySelection.js';
import { liveKey, ownedBundlesOf, unitKey, type DeliveredDocument, type IDeliveryUnit, type UnitNames } from './deliveryUnits.js';
import { coreNeedsOwnFeatureLine, requiredFeatureName, requiredUnitName, requirementsOf, wrongBundleLine } from './requirementGraph.js';
import { FEATURE_TYPE } from 'herp-types';

/**
 * @file The resolution of `requires` for one run of a package, the pure part. From every root a
 * walk follows what the delivered units require, and gives every entry its state:
 * - an own core: delivered;
 * - an own feature: delivered when it is on by itself, else switched on with the units that require
 *   it (activatesAlso, requiredBy). A reapply switches nothing on. A feature marked deleted
 *   refuses;
 * - a unit of another app, judged from the instance alone: installed (a core whose bundle is
 *   present, a feature whose yml lies live in its bundle); refused for a bundle the instance does
 *   not have, a feature marked deleted or lying in another bundle, or a bundle no installed app
 *   delivers (with a line of its own when that is the package's own bundle); otherwise another
 *   installed app may deliver it (otherApp), and the plan resolves that need. A reapply and a
 *   reconcile never switch on a feature of another app. The second pass gets the plan's answers:
 *   coActivated, or the line that refuses. A walk takes such an answer before it asks the instance:
 *   so a plan of another app further up the run hands in the units that run brings, which the
 *   instance does not hold yet.
 * The entry of the core that names a feature of its own bundle (judged by the bundle the feature
 * really lies in) and an entry that names a feature of the package under another bundle are
 * refused, switch nothing on, and leave their lines to the graph (requirementGraph.ts), which names
 * them once for the whole package.
 *
 * Roots: the cores and the explicit roots (installed, chosen) refuse the run with a requirement
 * they cannot meet. An auto root (on by default, or already there) that reaches such a requirement
 * stays off with all that only it pulls in (withheld), and the run goes on without it. A transient
 * refusal of the plan is the exception: the other app is busy, and the same run may pass once its
 * other run is done. It refuses the run whatever root reaches it, so an auto root never stays off
 * for it (the trial counts it as a problem of the run), and its lines are named (transient). It may
 * bring a lasting line along (the activation plan of the other app met a busy app and has a problem
 * that lasts too): that line is a refusal that lasts, so it still holds an auto root back. An auto
 * root that stays off shows the entries of its trial, and its entry of an own feature carries the
 * refusal met further down from that feature, so the root always shows the refused entry that holds
 * it back. Any other feature that stays off shows the states of its entries without switching on,
 * refusing or asking another app. Pure: the caller hands in the states of the features and what the
 * instance holds.
 */

/** An app whose manifest names a bundle, as the instance lists it for that bundle. */
export interface IBundleApp {
    hid: string;
    label: string;
    installed: boolean;
}

/** What the resolution reads of the instance. */
export interface IRequirementInstance {
    /** Every feature yml in the tree, live or marked deleted. */
    featureYmls: ReadonlyArray<IFeatureYmlInTree>;
    /** The documents the instance holds, each as liveKey(hid, bundle). */
    live: ReadonlySet<string>;
    /** Whether a hid is a system object: a bundle the system knows is present. */
    isSystem(hid: string): boolean;
    /** The apps whose manifest names the bundle, installed or not, the running app left out. */
    appsOfBundle(bundle: string): ReadonlyArray<IBundleApp>;
}

/** Where the walk starts. The own cores are always explicit roots. */
export interface IRequirementRoots {
    /** Features the run delivers whatever they need: the installed and the chosen ones. */
    explicit: ReadonlyArray<string>;
    /** Features the run switches on by itself: on by default at an install without a choice, or already there. */
    auto: ReadonlyArray<string>;
}

/** What the plan of the run resolved for a need on another app. */
export type ForeignResolution =
    | { state: 'coActivated'; app: string }
    | {
        state: 'refused';
        /** The line for a unit that needs it, both named as a line names them (unit, then the feature as the entry names it). */
        lineFor(unit: string, feature: string): string;
        /**
         * Whether the refusal is transient: the other app is busy, so trying again may pass. It
         * refuses the run whatever root reaches it, an auto root too, which does not stay off for it.
         */
        transient?: boolean;
        /**
         * Only with a transient refusal: a line that lasts and that the same need meets too. The
         * activation plan of the other app met a busy app and has a problem that lasts as well. Like
         * any lasting refusal, it holds an auto root back.
         */
        lastingLine?: string;
    };

/** A feature of another app the delivered units need, for the plan to resolve. */
export interface IForeignNeed {
    bundle: string;
    feature: string;
    /** The label the first entry gives it. */
    label?: string;
    /** The units that need it: a Feature hid, or the Bundle hid of a core. */
    requiredBy: Array<string>;
}

export interface IRequirementResolutionInput {
    /** The whole package. */
    configurations: ReadonlyArray<DeliveredDocument>;
    /** The bundle hid of the app's manifest. */
    ownBundle: string;
    /** The state of every feature of the package (deliverySelection.featureStatesOf). */
    states: ReadonlyMap<string, IFeatureStateOf>;
    roots: IRequirementRoots;
    run: DeliveryRun;
    instance: IRequirementInstance;
    /** The names of the units, with those of the tree and of the other packages of the run. */
    names: UnitNames;
    /**
     * What the plan resolved for the units of other apps, by unitKey of the needed unit: the needs of
     * the first pass, and the units another app further up the run brings. A walk takes it before it
     * asks the instance. Without an answer a need is otherApp and listed in foreignNeeds.
     */
    foreign?: ReadonlyMap<string, ForeignResolution>;
}

export interface IRequirementResolution {
    /** The features the run delivers: the roots that stay on and every own feature they switch on. */
    on: Set<string>;
    /** For a feature the walk switched on: the units that need it (a Feature hid, or the Bundle hid of a core), in the order found. */
    requiredBy: Map<string, Array<string>>;
    /** The resolved entries of every own unit, by the hid of its yml (a Feature hid, or the Bundle hid of a core), in package order. */
    entryStates: Map<string, Array<IAppReviewRequirement>>;
    /** The features of other apps the delivered units need and the plan has not resolved, each once. */
    foreignNeeds: Array<IForeignNeed>;
    /** The auto roots that stay off, because a requirement of theirs, or of a feature only they pull in, cannot be met. */
    withheld: Set<string>;
    /**
     * The lines that refuse the run: a requirement an explicit root reaches and cannot meet, and a
     * transient refusal any root reaches.
     */
    problems: Array<string>;
    /** The lines of `problems` that come from a transient refusal of the plan (a busy app): trying again may pass. */
    transient: Array<string>;
}

/** An own unit with the yml that declares what it needs. */
interface IOwnUnitWithYml {
    unit: IDeliveryUnit;
    yml: DeliveredDocument;
}

/** What a walk has built: the features that are on, and what it found on the way. */
interface IWalkState {
    on: Set<string>;
    requiredBy: Map<string, Array<string>>;
    entryStates: Map<string, Array<IAppReviewRequirement>>;
    needs: Map<string, IForeignNeed>;
}

/** How one entry is met. */
interface IJudged {
    requirement: IAppReviewRequirement;
    /** An own feature the walk switches on: by itself (a root), or for the requiring unit. */
    switchOn?: { feature: string; root: boolean };
    /** A need on another app, for the plan. */
    needsTheOtherApp?: boolean;
    /** Whether the refusal counts for the run. */
    refuses?: boolean;
    /** Whether the refusal is transient (ForeignResolution): it refuses the run whatever root reaches it. */
    transient?: boolean;
    /** The lasting line a transient refusal brings along (ForeignResolution): a refusal of its own that lasts. */
    lasting?: string;
}

/** A refusal a walk met: its line, and whether it is transient. */
interface IRefusal {
    problem: string;
    transient: boolean;
}

/** How an entry is judged: in a walk of the run, or to show it for a feature that stays off. */
type JudgeMode = 'walk' | 'show';

/**
 * Whether a run switches on the features of other apps its units need: an install, an update and an
 * activation. A reapply and a reconcile never do. The one place of that rule.
 */
export function switchesOnOtherApps(run: DeliveryRun): boolean {
    return run === 'install' || run === 'update' || run === 'activate';
}

/**
 * The line for a unit that needs a feature of a bundle no installed app delivers. `added` names an
 * app of that bundle that is not installed, when there is one.
 */
export function noDelivererLine(unit: string, feature: string, bundle: string, added?: string): string {
    return `${unit} needs feature ${feature} of ${bundle}, which is not installed, and no installed app delivers bundle ${bundle} — `
        + `there is no package to switch it on from${added === undefined ? '' : ` — install ${quoted(added)} first`}`;
}

/** A copy of a walk state that a trial walk may change. */
function copyOf(state: IWalkState): IWalkState {
    return {
        on: new Set(state.on),
        requiredBy: new Map([...state.requiredBy].map(([feature, by]) => [feature, [...by]])),
        entryStates: new Map(state.entryStates),
        needs: new Map([...state.needs].map(([key, need]) => [key, { ...need, requiredBy: [...need.requiredBy] }])),
    };
}

/**
 * The own units of a package with their ymls, in package order: the core of every bundle whose yml
 * it ships, and every feature yml it delivers (one per feature, in the bundle its state names).
 */
function ownUnitsWithYml(configurations: ReadonlyArray<DeliveredDocument>, owned: ReadonlySet<string>, states: ReadonlyMap<string, IFeatureStateOf>): Map<string, IOwnUnitWithYml> {
    const units = new Map<string, IOwnUnitWithYml>();
    for (const yml of configurations) {
        const hid = String(yml._hid ?? '');
        if (units.has(hid)) {
            continue;
        }
        if (yml.type === 'bundle' && owned.has(hid)) {
            units.set(hid, { unit: { bundle: hid }, yml });
        } else if (yml.type === FEATURE_TYPE && states.get(hid)?.bundle === String(yml.bundle)) {
            units.set(hid, { unit: { bundle: String(yml.bundle), feature: hid }, yml });
        }
    }
    return units;
}

/**
 * The entries an auto root that stays off shows: those of its trial walk. An entry that names an own
 * feature carries the first refused entry the trial met on the way down from that feature, so the
 * root shows the refusal that holds it back. A feature that was on before the trial has no
 * refused entry in an answer that is shown: its refusal would refuse the run.
 */
function withheldEntriesOf(root: string, trial: IWalkState): Array<IAppReviewRequirement> {
    const refusalBelow = (feature: string, seen: Set<string>): string | undefined => {
        if (seen.has(feature)) {
            return undefined;
        }
        seen.add(feature);
        for (const entry of trial.entryStates.get(feature) ?? []) {
            if (entry.state === 'refused' && entry.problem !== undefined) {
                return entry.problem;
            }
            const below = entry.feature !== undefined ? refusalBelow(entry.feature, seen) : undefined;
            if (below !== undefined) {
                return below;
            }
        }
        return undefined;
    };
    return (trial.entryStates.get(root) ?? []).map((entry): IAppReviewRequirement => {
        const problem = entry.state !== 'refused' && entry.feature !== undefined ? refusalBelow(entry.feature, new Set([root])) : undefined;
        return problem === undefined ? entry : { ...entry, state: 'refused', problem };
    });
}

/** Resolve the requirements of a run, by the rule of the file header. */
export function resolveRequirements(input: IRequirementResolutionInput): IRequirementResolution {
    const { configurations, states, run, instance, names } = input;
    const owned = ownedBundlesOf(configurations, input.ownBundle);
    const units = ownUnitsWithYml(configurations, owned, states);
    const features = [...units.keys()].filter((hid) => states.has(hid));
    const explicit = new Set(input.roots.explicit.filter((hid) => states.has(hid)));
    const auto = new Set(input.roots.auto.filter((hid) => states.has(hid) && !explicit.has(hid)));
    const isRoot = (feature: string): boolean => explicit.has(feature) || auto.has(feature);
    const isPresent = (bundle: string): boolean => owned.has(bundle) || instance.live.has(liveKey(bundle, undefined)) || instance.isSystem(bundle);

    /** How an entry of a unit is met, in a walk of the run or to show it. */
    const judge = (unit: IDeliveryUnit, entry: IRequirement, mode: JudgeMode, on: ReadonlySet<string>): IJudged => {
        const name = names.unit(unit);
        const met = (state: IAppReviewRequirement['state'], app?: string): IJudged => ({ requirement: { ...entry, state, ...app === undefined ? {} : { app } } });
        const refused = (problem: string, counts = true, transient = false): IJudged => ({
            requirement: { ...entry, state: 'refused', problem },
            refuses: counts && mode === 'walk',
            ...transient ? { transient: true } : {},
        });
        const missing = (): IJudged => {
            const required = requiredUnitName(entry, names);
            return refused(`${name} needs ${required} (${escaped(entry.bundle)}), which this instance does not have — install ${required} first`);
        };

        /** What the plan of the run resolved for a unit of another app: in a walk, it counts before the instance. */
        const resolvedByThePlan = (featureName: string): IJudged | undefined => {
            const resolution = mode === 'walk' ? input.foreign?.get(unitKey(entry)) : undefined;
            if (resolution?.state === 'coActivated') {
                return met('coActivated', resolution.app);
            }
            if (resolution?.state !== 'refused') {
                return undefined;
            }
            const judged = refused(resolution.lineFor(name, featureName), true, resolution.transient === true);
            return resolution.lastingLine === undefined ? judged : { ...judged, lasting: resolution.lastingLine };
        };

        const feature = entry.feature;
        if (feature === undefined) {
            if (owned.has(entry.bundle)) {
                return met('delivered');
            }
            return resolvedByThePlan(requiredUnitName(entry, names)) ?? (isPresent(entry.bundle) ? met('installed') : missing());
        }
        const featureName = requiredFeatureName(entry, names);
        const own = states.get(feature);
        if (own !== undefined && own.bundle !== entry.bundle) {
            return refused(wrongBundleLine(name, entry, own.bundle, names), false);
        }
        // The bundle the feature really lies in: its own state, else a live yml of the tree. A
        // feature that lies in another bundle is no feature of the core's bundle: wrongBundleLine
        // below refuses it.
        const realBundle = own?.bundle ?? instance.featureYmls.find((yml) => yml.hid === feature && !yml.deleted)?.bundle ?? entry.bundle;
        if (unit.feature === undefined && entry.bundle === unit.bundle && realBundle === unit.bundle) {
            return refused(coreNeedsOwnFeatureLine(name, entry, names), false);
        }
        if (own !== undefined) {
            if (own.state === 'markedDeleted') {
                return refused(`${name} needs feature ${featureName}, which lies marked deleted in ${escaped(own.deletedPath ?? 'the tree')} — remove the file or the flag first`);
            }
            if (mode === 'show') {
                return met(on.has(feature) ? 'delivered' : 'activatesAlso');
            }
            if (isRoot(feature)) {
                return { ...met('delivered'), switchOn: { feature, root: true } };
            }
            if (run === 'reapply') {
                return refused(`${name} needs feature ${featureName}, which is not installed — a reapply switches nothing on: activate ${featureName} first`);
            }
            return { ...met('activatesAlso'), switchOn: { feature, root: false } };
        }

        // A feature of another app, or of the own bundle that this package does not deliver.
        const planned = resolvedByThePlan(featureName);
        if (planned !== undefined) {
            return planned;
        }
        if (!isPresent(entry.bundle)) {
            return missing();
        }
        const bundle = names.bundle(entry.bundle);
        const ymls = instance.featureYmls.filter((yml) => yml.hid === feature);
        if (ymls.some((yml) => yml.bundle === entry.bundle && !yml.deleted)) {
            return met('installed');
        }
        const deleted = ymls.find((yml) => yml.bundle === entry.bundle);
        if (deleted !== undefined) {
            return refused(`${name} needs feature ${featureName} of ${bundle}, which lies marked deleted in ${escaped(deleted.path)} — remove the file or the flag first`);
        }
        const elsewhere = ymls.find((yml) => !yml.deleted);
        if (elsewhere !== undefined) {
            return refused(wrongBundleLine(name, entry, elsewhere.bundle, names));
        }
        const apps = instance.appsOfBundle(entry.bundle);
        const installed = apps.filter((app) => app.installed);
        if (installed.length === 0) {
            if (owned.has(entry.bundle)) {
                return refused(`${name} needs feature ${featureName} of its bundle ${bundle}, which this package does not deliver`);
            }
            return refused(noDelivererLine(name, featureName, bundle, apps[0]?.label));
        }
        if (mode === 'show') {
            return met('otherApp');
        }
        if (!switchesOnOtherApps(run)) {
            const app = quoted(installed[0].label);
            return refused(
                `${name} needs feature ${featureName} of app ${app}, which is not installed — a ${run === 'reapply' ? 'reapply' : 'reconcile'} switches on no `
                + `feature of another app: switch it on in ${app} first`,
            );
        }
        return { ...met('otherApp'), needsTheOtherApp: true };
    };

    /** A walk from `starts` over what the units require, into `state`. Answers the refusals it met. */
    const walk = (starts: ReadonlyArray<string>, state: IWalkState): Array<IRefusal> => {
        const refusals: Array<IRefusal> = [];
        const queue = [...starts];
        const visited = new Set<string>();
        for (let hid = queue.shift(); hid !== undefined; hid = queue.shift()) {
            const own = units.get(hid);
            if (own === undefined || visited.has(hid)) {
                continue;
            }
            visited.add(hid);
            const resolved: Array<IAppReviewRequirement> = [];
            for (const entry of requirementsOf(own.yml)) {
                const judged = judge(own.unit, entry, 'walk', state.on);
                resolved.push(judged.requirement);
                if (judged.switchOn !== undefined) {
                    const { feature, root } = judged.switchOn;
                    if (!root) {
                        const by = state.requiredBy.get(feature) ?? [];
                        state.requiredBy.set(feature, by.includes(hid) ? by : [...by, hid]);
                    }
                    if (!state.on.has(feature)) {
                        state.on.add(feature);
                        queue.push(feature);
                    }
                }
                if (judged.needsTheOtherApp === true && entry.feature !== undefined) {
                    const key = unitKey({ bundle: entry.bundle, feature: entry.feature });
                    const need = state.needs.get(key) ?? { bundle: entry.bundle, feature: entry.feature, ...entry.label === undefined ? {} : { label: entry.label }, requiredBy: [] };
                    state.needs.set(key, need.requiredBy.includes(hid) ? need : { ...need, requiredBy: [...need.requiredBy, hid] });
                }
                if (judged.refuses === true && judged.requirement.problem !== undefined) {
                    refusals.push({ problem: judged.requirement.problem, transient: judged.transient === true });
                }
                if (judged.refuses === true && judged.lasting !== undefined) {
                    refusals.push({ problem: judged.lasting, transient: false });
                }
            }
            state.entryStates.set(hid, resolved);
        }
        return refusals;
    };

    // The explicit roots: the cores first, then the installed and chosen features, in package order.
    let state: IWalkState = { on: new Set(explicit), requiredBy: new Map(), entryStates: new Map(), needs: new Map() };
    const cores = [...units.keys()].filter((hid) => !states.has(hid));
    const explicitRefusals = walk([...cores, ...features.filter((hid) => explicit.has(hid))], state);
    const problems = explicitRefusals.map((refusal) => refusal.problem);
    const transient = explicitRefusals.filter((refusal) => refusal.transient).map((refusal) => refusal.problem);

    // Every auto root on trial: it stays off with all it pulls in when it meets a refusal that
    // lasts. A transient refusal refuses the run instead: the root does not stay off for it.
    const withheld = new Set<string>();
    const withheldEntries = new Map<string, Array<IAppReviewRequirement>>();
    for (const root of features.filter((hid) => auto.has(hid))) {
        if (state.on.has(root)) {
            continue;
        }
        const trial = copyOf(state);
        trial.on.add(root);
        const refusals = walk([root], trial);
        const transientLines = refusals.filter((refusal) => refusal.transient).map((refusal) => refusal.problem);
        problems.push(...transientLines);
        transient.push(...transientLines);
        if (refusals.every((refusal) => refusal.transient)) {
            state = trial;
            continue;
        }
        withheld.add(root);
        withheldEntries.set(root, withheldEntriesOf(root, trial));
    }

    // Every unit in package order: as a walk resolved it, else shown as it stays off.
    const entryStates = new Map<string, Array<IAppReviewRequirement>>();
    for (const [hid, own] of units) {
        const resolved = state.entryStates.get(hid) ?? withheldEntries.get(hid)
            ?? requirementsOf(own.yml).map((entry) => judge(own.unit, entry, 'show', state.on).requirement);
        entryStates.set(hid, resolved);
    }

    return { on: state.on, requiredBy: state.requiredBy, entryStates, foreignNeeds: [...state.needs.values()], withheld, problems, transient };
}
