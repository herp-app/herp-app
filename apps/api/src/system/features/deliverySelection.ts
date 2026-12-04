import _ from 'lodash';
import type { AppFeatureState, IAppMigration, IAppReviewCoreRequirements, IAppReviewFeature } from 'herp-types';
import { FEATURE_HID_PREFIX, FEATURE_TYPE, isHid, isHidOfType } from 'herp-types';
import { quoted } from './deliveryMessages.js';
import { UnitNames, deliveryUnitsOf, isDockOnly, liveKey, type DeliveredDocument, type IDeliveryUnit, type IDeliveryUnitEntry } from './deliveryUnits.js';
import type { IFeatureDocumentInTree } from '../migrations/configOperations/helpers.js';
import { mergeUnitTranslations, translationConflicts } from './featureTranslations.js';
import { allowedUnitsOf, requirementGraphProblems, requirementSourceOf, type IRequirementSource } from './requirementGraph.js';
import { resolveRequirements, type ForeignResolution, type IBundleApp, type IForeignNeed } from './requirementResolution.js';
import { strictReferenceProblems } from './strictReferences.js';
import { unitIndexOf, type IUnitIndex } from './unitIndex.js';

/**
 * @file The selection of a delivery: which units of a package a run delivers, and whose app
 * migrations run (runFeatures; the callers filter the migrations of their range with
 * migrationsOfUnits). Pure: the caller reads the instance at most once per run (the
 * feature ymls in the tree, the documents, the test of a system object) and hands it in.
 *
 * A feature is on when it is installed (its yml lies live in the tree, in its bundle), already
 * there (a whole object it owns lies on the instance with its hid in its bundle, ownsALiveObject,
 * so it counts as installed), chosen, on by default at a reviewed install without a choice, or
 * required by a unit that is on. Which of the first four count depends on the run:
 * - install: installed, already there, the choice; without a choice, the features on by default.
 * - update: installed, already there, the choice. No default.
 * - reconcileInstall, reconcileUpdate: installed and already there. No choice, no default.
 * - reapply: installed only.
 * - activate: installed, already there, the choice. At least one chosen feature must be off or
 *   already there, so that the activation writes its yml.
 * A feature whose yml lies marked deleted is never on. A document is kept when its unit is the
 * core or a feature that is on, in package order: a feature's yml, documents, docks and
 * translations go in or out together.
 *
 * What the units need (`requires`) is resolved from these roots (requirementResolution.ts): the
 * cores, the installed and the chosen features are explicit, the features on by default and those
 * already there are on by themselves. A feature they require is switched on with them, and
 * every entry gets its state. A requirement an explicit root cannot meet refuses the run. A feature
 * on by itself that meets one stays off with what only it pulls in (withheld), and the run goes on.
 * Only a transient answer of the plan (the other app is busy) refuses the run whatever root
 * reaches it: trying again may pass, so a feature on by itself does not stay off for it (transient).
 * A feature of another installed app that a delivered unit needs is left to the plan (foreignNeeds).
 * The plan hands its answers back (foreign), with the packages of the other apps it switches on
 * (coActivated): their units have names, declare what they require, and own objects the run may
 * point at (the lens of the run).
 * The graph of `requires` (a circle, a feature named under another bundle) and the strict reference
 * check are checked on the whole package, whatever the run selects. The lines of the strict
 * reference check stay a list of their own (strict), and strictLinesRefuse decides by the run
 * whether they refuse it.
 *
 * The migrations of a feature run when it is installed, already there (also when it stays off,
 * withheld), or marked deleted while it still owns a live object (runFeaturesOf). Such a
 * feature whose whole objects are not all live, or that stays off, is named in incompleteFeatures:
 * its migrations skip a missing target, because its delivery brings that object in its new shape,
 * in this run or a later one, or because what it needs is not there.
 *
 * Three rules of the run:
 * - a feature already there runs the app migrations of the run
 *   (ALREADY_THERE_FEATURES_RUN_MIGRATIONS, the one place of that rule).
 * - a feature that is not installed is 'off', also when it is new in this version. There is no
 *   state for 'new' (featureStatesOf).
 * - the lines of the strict reference check refuse an install, an update and an activation and
 *   their reviews. A reapply and a reconcile go on and write them as warnings (strictLinesRefuse).
 */

/** The run a selection is made for. */
export type DeliveryRun = 'install' | 'reconcileInstall' | 'update' | 'reconcileUpdate' | 'reapply' | 'activate';

/** A feature yml as the tree holds it, read once per run from disk, without its document. */
export type IFeatureYmlInTree = Omit<IFeatureDocumentInTree, 'data'>;

/** What a selection needs to know of the instance. */
export interface IDeliveryInstance {
    /** Every feature yml in the tree, live or marked deleted, whether it builds or not. */
    featureYmls: ReadonlyArray<IFeatureYmlInTree>;
    /** The documents the instance holds (ConfigurationDAO.getAll), each as liveKey(hid, bundle). */
    live: ReadonlySet<string>;
    /**
     * The documents the instance holds (ConfigurationDAO.getAll): the unit of each object, the names
     * of the units, and what a unit the package does not ship requires.
     */
    documents: ReadonlyArray<Readonly<Record<string, unknown>>>;
    /** Whether a hid is a system object. A bundle the system knows is present. */
    isSystem(hid: string): boolean;
    /** The apps whose manifest names the bundle, installed or not, the running app left out. */
    appsOfBundle(bundle: string): ReadonlyArray<IBundleApp>;
}

/** What the state of the features of a package is read from. */
export type IFeatureStateInstance = Pick<IDeliveryInstance, 'featureYmls' | 'live'>;

export { liveKey };

/** The state of one feature of the package on the instance. */
export interface IFeatureStateOf {
    state: AppFeatureState;
    /** The bundle of the feature, as its yml in the package names it. */
    bundle: string;
    /** The name of the feature, as its yml in the package names it. */
    name: string;
    /** Where its yml lies marked deleted, for the state markedDeleted. */
    deletedPath?: string;
    /** Whether a whole object of the feature lies live on the instance (ownsALiveObject). */
    ownsLiveObjects: boolean;
    /** Whether every whole object of the feature lies live on the instance. */
    allObjectsLive: boolean;
}

/** A choice of features, checked. */
export interface IFeatureChoice {
    /** The chosen hids, each once, in the order given. Undefined when there is no choice. */
    chosen: Array<string> | undefined;
    problems: Array<string>;
}

export interface IDeliverySelectionInput {
    /** The whole package. */
    configurations: ReadonlyArray<DeliveredDocument>;
    /** The bundle hid of the app's manifest. */
    ownBundle: string;
    run: DeliveryRun;
    /** The features the operator switches on, as the request carries them. Unchecked. */
    chosen?: unknown;
    instance: IDeliveryInstance;
    /**
     * What the plan resolved for the units of other apps, by unitKey: the needs it resolved, and the
     * units other apps further up the run bring (requirementResolution.ts).
     */
    foreign?: ReadonlyMap<string, ForeignResolution>;
    /** The packages of the other apps the run switches on, dependency first. */
    coActivated?: ReadonlyArray<ICoDeliveredPackage>;
}

/** A package of another app that the run switches on. */
export interface ICoDeliveredPackage {
    /** Its whole package: what its units require, and their names. */
    configurations: ReadonlyArray<DeliveredDocument>;
    /** What its activation delivers: the objects the units of the run may point at. */
    selected: ReadonlyArray<DeliveredDocument>;
    /** The bundle hid of the manifest of its app. */
    ownBundle: string;
}

/**
 * How a run knows the units it meets: their names, where what they require is read, and the unit of
 * a hid. The package of the run comes first, then the packages of the other apps it switches on,
 * then the tree.
 */
export interface IDeliveryLens {
    names: UnitNames;
    source: IRequirementSource;
    index: IUnitIndex;
}

export interface IDeliverySelection {
    /** The documents of the selected units, in package order, with their translations merged. */
    configurations: Array<DeliveredDocument>;
    /**
     * Every feature of the package, with its state, its requires resolved, whether the run delivers
     * it, and, for a feature the run switches on because other units need it, those units (requiredBy).
     */
    features: Array<IAppReviewFeature>;
    /** The features whose app migrations the run runs. */
    runFeatures: Set<string>;
    /**
     * The features of runFeatures that own a whole object the instance does not hold (a run that
     * stopped after their yml, or a feature already there through only some of its objects), and
     * those that stay off (withheld). Their migrations skip a missing target (applyAppMigrations),
     * because their delivery brings that object in its new shape, in this run or a later one, or
     * because what they need is not there.
     */
    incompleteFeatures: Set<string>;
    /**
     * The lines that refuse the run: the structural problems of the whole package, the problems of
     * the choice, the graph of `requires`, a requirement the run cannot meet, and the lines of the
     * strict reference check when they refuse this run (strictLinesRefuse). Without a feature yml,
     * the structural problems about hids are left to the validation (selectDelivery).
     */
    problems: Array<string>;
    /**
     * The lines of the strict reference check of the whole package, a list of their own at every
     * run: the core requiring a feature of its own bundle, and a document pointing at or docking into
     * a unit its unit does not require. Where they refuse the run, `problems` holds them too.
     * Elsewhere the run goes on with them as warnings.
     */
    strict: Array<string>;
    /** The cores of the package whose bundle yml declares `requires`, each entry resolved, in package order. */
    requirements: Array<IAppReviewCoreRequirements>;
    /** The features of other installed apps the delivered units need, for the plan to resolve. */
    foreignNeeds: Array<IForeignNeed>;
    /**
     * The features on by themselves (on by default, already there) that stay off, because a
     * requirement of theirs, or of a feature only they switch on, cannot be met. Each is listed in
     * `features` as not selected, with the entry that cannot be met. A transient answer of the plan
     * (a busy app) never leaves one off: it refuses the run.
     */
    withheld: Set<string>;
    /**
     * The lines of `problems` that come from a transient answer of the plan (the other app is busy):
     * trying again may pass. The plan of an app further up the run hands such a refusal on as
     * transient.
     */
    transient: Array<string>;
    /** How the run knows the units it meets, for the unit scope of the plan. */
    lens: IDeliveryLens;
}

/**
 * A feature already there at an update (a whole object of it lies on the instance) runs the app
 * migrations of the update range, like a feature installed before the run. Its objects lie on the
 * instance in their old shape and need the renames and removes of the range.
 */
export const ALREADY_THERE_FEATURES_RUN_MIGRATIONS = true;

/**
 * The problem of an activation whose choice switches on no feature: no chosen feature is off or
 * already there (switchesOn). The review of an activation shows that state instead of refusing it
 * (activateFeatures.ts), so it finds the line by this constant.
 */
export const ACTIVATION_SWITCHES_ON_NOTHING = 'The activation switches on no feature — choose at least one feature that is not installed';

/**
 * Whether the lines of the strict reference check refuse a run of this kind, the one place of
 * that rule. The strict rule (a document points at or docks into only what its unit requires, or a
 * system object) is a rule for the author of an app, checked where the operator consents to a
 * package. So it refuses an install, an update and an activation, and their reviews.
 * A reapply and a reconcile repair or catch up a package consented before, so they go on, and the
 * lines are warnings for them. Every other line of a plan refuses every run.
 */
export function strictLinesRefuse(run: DeliveryRun): boolean {
    return run === 'install' || run === 'update' || run === 'activate';
}

/** The feature ymls of the package that own their unit, in package order. */
function packageFeaturesOf(configurations: ReadonlyArray<DeliveredDocument>, entries: ReadonlyArray<IDeliveryUnitEntry>): Array<{ document: DeliveredDocument; entry: IDeliveryUnitEntry }> {
    return entries
        .filter((entry) => entry.role === 'owner' && configurations[entry.index]?.type === FEATURE_TYPE && entry.unit.feature !== undefined)
        .map((entry) => ({ document: configurations[entry.index], entry }));
}

/**
 * The test of a feature already there: whether it owns a live object. That is a whole object of the
 * feature in the package (an owner, no feature yml, no translation, and no document that is a dock
 * only, isDockOnly) whose hid lies live on the instance in the same bundle. A copy of the hid in
 * another bundle is no object of the feature: it leaves the feature off.
 */
export function ownsALiveObject(
    configurations: ReadonlyArray<DeliveredDocument>,
    entries: ReadonlyArray<IDeliveryUnitEntry>,
    unit: Required<IDeliveryUnit>,
    instance: IFeatureStateInstance,
): boolean {
    return wholeObjectsOf(configurations, entries, unit).some((owned) => isLive(owned, instance));
}

/** The whole objects of a feature in the package: the documents ownsALiveObject looks at. */
function wholeObjectsOf(
    configurations: ReadonlyArray<DeliveredDocument>,
    entries: ReadonlyArray<IDeliveryUnitEntry>,
    unit: Required<IDeliveryUnit>,
): Array<DeliveredDocument> {
    return entries
        .filter((candidate) => candidate.role === 'owner' && candidate.unit.feature === unit.feature && candidate.unit.bundle === unit.bundle)
        .map((candidate) => configurations[candidate.index])
        .filter((owned) => owned.type !== FEATURE_TYPE && owned.type !== 'translation' && !isDockOnly(owned));
}

/** Whether a document's hid lies live on the instance in its bundle. */
function isLive(document: DeliveredDocument, instance: IFeatureStateInstance): boolean {
    return instance.live.has(liveKey(document._hid, document.bundle));
}

/**
 * The state of every feature of the package on the instance, by its hid, in package order:
 * - installed: a live yml of this hid and this bundle lies in the tree;
 * - markedDeleted: only a yml marked deleted lies there. It is never delivered, and never adopted.
 *   Its migrations still run while it owns a live object (runFeaturesOf);
 * - alreadyThere: not installed, and it owns a live object (ownsALiveObject), so it counts as
 *   installed;
 * - off: everything else. A feature new in this version is off too: the core keeps no list of the
 *   features an older package offered.
 * A yml of the same hid in another bundle does not count. Each state also says whether the
 * feature owns a live object and whether all its whole objects are live.
 */
export function featureStatesOf(
    configurations: ReadonlyArray<DeliveredDocument>,
    entries: ReadonlyArray<IDeliveryUnitEntry>,
    instance: IFeatureStateInstance,
): Map<string, IFeatureStateOf> {
    const states = new Map<string, IFeatureStateOf>();
    for (const { document, entry } of packageFeaturesOf(configurations, entries)) {
        const hid = String(entry.unit.feature);
        if (states.has(hid)) {
            continue;
        }
        const bundle = entry.unit.bundle;
        const name = String(document.name ?? hid);
        const ymls = instance.featureYmls.filter((yml) => yml.hid === hid && yml.bundle === bundle);
        const deleted = ymls.find((yml) => yml.deleted);
        const objects = wholeObjectsOf(configurations, entries, { bundle, feature: hid });
        const live = { ownsLiveObjects: objects.some((owned) => isLive(owned, instance)), allObjectsLive: objects.every((owned) => isLive(owned, instance)) };
        if (ymls.some((yml) => !yml.deleted)) {
            states.set(hid, { state: 'installed', bundle, name, ...live });
        } else if (deleted) {
            states.set(hid, { state: 'markedDeleted', bundle, name, deletedPath: deleted.path, ...live });
        } else {
            states.set(hid, { state: live.ownsLiveObjects ? 'alreadyThere' : 'off', bundle, name, ...live });
        }
    }
    return states;
}

/**
 * Check a choice of features: a list of hids of features of this package to switch on (a choice
 * never switches one off). No key (undefined or null) is no choice. A hid given twice
 * counts once, and a feature that is on already is a no-op. Refused: what is no list, an entry that
 * is no feature hid, a hid this package delivers no feature of, and a feature whose yml lies
 * marked deleted, with its path.
 */
export function checkFeatureChoice(chosen: unknown, states: ReadonlyMap<string, IFeatureStateOf>): IFeatureChoice {
    if (chosen === undefined || chosen === null) {
        return { chosen: undefined, problems: [] };
    }
    if (!Array.isArray(chosen)) {
        return { chosen: undefined, problems: [`features is not a list of feature hids: ${quoted(typeof chosen === 'object' ? JSON.stringify(chosen) : chosen)}`] };
    }
    const problems: Array<string> = [];
    const valid: Array<string> = [];
    chosen.forEach((entry: unknown, index) => {
        if (typeof entry !== 'string') {
            problems.push(`features[${index}] is not the hid of a feature`);
            return;
        }
        if (!isHid(entry) || !isHidOfType(entry, FEATURE_HID_PREFIX)) {
            problems.push(`features[${index}] ${quoted(entry)} is not the hid of a feature`);
            return;
        }
        const state = states.get(entry);
        if (!state) {
            problems.push(`This app delivers no feature ${quoted(entry)}`);
            return;
        }
        if (state.state === 'markedDeleted') {
            problems.push(`feature ${quoted(state.name)} lies marked deleted in ${state.deletedPath ?? 'the tree'} — remove the file or the flag first`);
            return;
        }
        valid.push(entry);
    });
    return { chosen: _.uniq(valid), problems };
}

/**
 * The features whose app migrations a run runs: those installed at the start of the run, and those
 * already there when the run delivers them. A feature marked deleted that still owns a live object
 * runs them too, though it is not delivered: its objects need the range, and nothing replays it
 * once the flag goes. So does a feature already there that stays off because what it needs cannot
 * be met (withheld): its objects lie live in their old shape too. A feature switched on now, chosen
 * or required by another unit, runs none, as at a fresh install: its yml state is its target.
 */
function runFeaturesOf(states: ReadonlyMap<string, IFeatureStateOf>, on: ReadonlySet<string>, withheld: ReadonlySet<string>): Set<string> {
    const run = new Set<string>();
    for (const [hid, { state, ownsLiveObjects }] of states) {
        if (state === 'installed'
            || (ALREADY_THERE_FEATURES_RUN_MIGRATIONS && state === 'alreadyThere' && (on.has(hid) || withheld.has(hid)))
            || (state === 'markedDeleted' && ownsLiveObjects)) {
            run.add(hid);
        }
    }
    return run;
}

/**
 * The migrations of the core and of the given features, in their order. A migration without
 * `feature` (or with null or "") belongs to the core.
 */
export function migrationsOfUnits<T extends Pick<IAppMigration, 'feature'>>(migrations: ReadonlyArray<T>, runFeatures: ReadonlySet<string>): Array<T> {
    return migrations.filter((migration) => !migration.feature || runFeatures.has(migration.feature));
}

/** Whether choosing a feature in this state switches it on: it is not installed yet, off or already there. */
function switchesOn(state: AppFeatureState | undefined): boolean {
    return state === 'off' || state === 'alreadyThere';
}

/** Whether a run takes the operator's choice. */
function takesAChoice(run: DeliveryRun): boolean {
    return run === 'install' || run === 'update' || run === 'activate';
}

/**
 * Where the walk over `requires` starts. The cores are explicit roots too: the resolution adds them.
 * - explicit: the installed features and the chosen ones;
 * - auto: the features on by default at an install without a choice, and those already there (not
 *   at a reapply, which keeps only what is installed).
 */
function rootsOf(
    configurations: ReadonlyArray<DeliveredDocument>,
    entries: ReadonlyArray<IDeliveryUnitEntry>,
    states: ReadonlyMap<string, IFeatureStateOf>,
    run: DeliveryRun,
    chosen: ReadonlyArray<string> | undefined,
): { explicit: Array<string>; auto: Array<string> } {
    const explicit = [...states].filter(([, { state }]) => state === 'installed').map(([hid]) => hid);
    const auto = [...states].filter(([, { state }]) => state === 'alreadyThere' && run !== 'reapply').map(([hid]) => hid);
    if (run === 'install' && chosen === undefined) {
        for (const { document, entry } of packageFeaturesOf(configurations, entries)) {
            if (document.enabledByDefault === true && states.get(String(entry.unit.feature))?.state === 'off') {
                auto.push(String(entry.unit.feature));
            }
        }
    }
    return { explicit: _.uniq([...explicit, ...chosen ?? []]), auto: _.uniq(auto) };
}

/**
 * How a run knows the units it meets: names from the package, the packages of the other apps it
 * switches on and the tree; requires read in the same order; the unit of a hid from the owners of
 * the package, then from what the other apps deliver, then from the tree.
 */
function deliveryLensOf(
    configurations: ReadonlyArray<DeliveredDocument>,
    ownBundle: string,
    entries: ReadonlyArray<IDeliveryUnitEntry>,
    instance: IDeliveryInstance,
    coActivated: ReadonlyArray<ICoDeliveredPackage>,
): IDeliveryLens {
    return {
        names: new UnitNames(configurations, [...coActivated.flatMap((other) => other.configurations), ...instance.documents]),
        source: requirementSourceOf({ packages: [configurations, ...coActivated.map((other) => other.configurations)], documents: instance.documents }),
        index: unitIndexOf({
            packages: [{ configurations, ownBundle, entries }, ...coActivated.map((other) => ({ configurations: other.selected, ownBundle: other.ownBundle }))],
            documents: instance.documents,
            isSystem: (hid) => instance.isSystem(hid),
        }),
    };
}

/**
 * The lines of the strict reference check of the whole package: the core requiring a feature
 * of its own bundle (from the graph), and every document pointing at or docking into a unit its unit
 * does not require.
 */
function strictLinesOf(
    configurations: ReadonlyArray<DeliveredDocument>,
    ownBundle: string,
    entries: ReadonlyArray<IDeliveryUnitEntry>,
    lens: IDeliveryLens,
    graphLines: ReadonlyArray<string>,
): Array<string> {
    const { names, index, source } = lens;
    return [
        ...graphLines,
        ...strictReferenceProblems({ whole: configurations, ownBundle, entries, names, index, allowedUnitsOf: (unit) => allowedUnitsOf(unit, source) }),
    ];
}

/**
 * Select what a run delivers, by the rule of the file header. The structural problems of the whole
 * package (deliveryUnitsOf, translationConflicts), the problems of the choice, of the graph of
 * `requires` and of the requirements the run cannot meet are returned, not thrown: the caller
 * refuses the run before the first write. So are the lines of the strict reference check, where
 * they refuse the run. A package without a feature yml returns no structural problem about its
 * hids: validateAppConfigurations names a stray copy among its lines. A choice handed to a
 * reconcile or a reapply is ignored: those runs take none.
 */
export function selectDelivery(input: IDeliverySelectionInput): IDeliverySelection {
    const { configurations, ownBundle, run, instance } = input;
    const units = deliveryUnitsOf(configurations, ownBundle);
    const states = featureStatesOf(configurations, units.entries, instance);
    const choice = takesAChoice(run) ? checkFeatureChoice(input.chosen, states) : { chosen: undefined, problems: [] };
    // A package without a feature yml has one unit per bundle, so its only problems about hids are
    // stray copies. The validation names them among the rest of its lines, in its own order.
    const hasFeatures = configurations.some((document) => document.type === FEATURE_TYPE);
    const structural = hasFeatures ? units.problems : units.featureKeyProblems;
    const problems = [...structural, ...translationConflicts(configurations), ...choice.problems];

    // A chosen feature that is off or already there gets its yml: either switches it on.
    if (run === 'activate' && !(choice.chosen ?? []).some((hid) => switchesOn(states.get(hid)?.state))) {
        problems.push(ACTIVATION_SWITCHES_ON_NOTHING);
    }

    const lens = deliveryLensOf(configurations, ownBundle, units.entries, instance, input.coActivated ?? []);
    const { names, source } = lens;
    const graph = requirementGraphProblems({ whole: configurations, ownBundle, names, source });
    const resolution = resolveRequirements({
        configurations, ownBundle, states, roots: rootsOf(configurations, units.entries, states, run, choice.chosen), run, instance, names,
        ...input.foreign === undefined ? {} : { foreign: input.foreign },
    });
    const strict = strictLinesOf(configurations, ownBundle, units.entries, lens, graph.strict);
    problems.push(...graph.problems, ...resolution.problems, ...strictLinesRefuse(run) ? strict : []);

    const on = resolution.on;
    const selected = units.entries
        .filter((entry) => entry.unit.feature === undefined || on.has(entry.unit.feature))
        .map((entry) => configurations[entry.index]);
    const runFeatures = runFeaturesOf(states, on, resolution.withheld);
    const incompleteFeatures = new Set([...runFeatures].filter((hid) => states.get(hid)?.allObjectsLive === false || resolution.withheld.has(hid)));

    const features: Array<IAppReviewFeature> = packageFeaturesOf(configurations, units.entries)
        .filter(({ entry }, index, all) => all.findIndex((other) => other.entry.unit.feature === entry.unit.feature) === index)
        .map(({ document, entry }) => {
            const hid = String(entry.unit.feature);
            const state = states.get(hid);
            const requiredBy = resolution.requiredBy.get(hid) ?? [];
            return {
                hid,
                bundle: entry.unit.bundle,
                name: String(document.name ?? ''),
                label: String(document.label ?? document.name ?? ''),
                ...typeof document.description === 'string' ? { description: document.description } : {},
                enabledByDefault: document.enabledByDefault === true,
                requires: resolution.entryStates.get(hid) ?? [],
                state: state?.state ?? 'off',
                selected: on.has(hid),
                ...requiredBy.length > 0 ? { requiredBy } : {},
            };
        });
    const requirements = [...resolution.entryStates]
        .filter(([hid, requires]) => !states.has(hid) && requires.length > 0)
        .map(([bundle, requires]) => ({ bundle, requires }));

    return {
        configurations: mergeUnitTranslations(selected),
        features,
        runFeatures,
        incompleteFeatures,
        problems,
        strict,
        requirements,
        foreignNeeds: resolution.foreignNeeds,
        withheld: resolution.withheld,
        transient: resolution.transient,
        lens,
    };
}
