import _ from 'lodash';
import type { IAppInstallationData, IAppReviewRequirement } from 'herp-types';
import { FEATURE_TYPE, isHidOfType } from 'herp-types';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import MigrationService from '../../migrations/MigrationService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import AppError from '../AppError.js';
import { escaped, quoted } from '../../features/deliveryMessages.js';
import { liveKey, selectDelivery, strictLinesRefuse, type DeliveryRun, type IDeliveryInstance, type IDeliverySelection } from '../../features/deliverySelection.js';
import { ownedBundlesOf, unitKey, type DeliveredDocument, type IDeliveryUnit, type UnitNames } from '../../features/deliveryUnits.js';
import { allowedUnitsOf, requirementSourceOf } from '../../features/requirementGraph.js';
import { noDelivererLine, switchesOnOtherApps, type ForeignResolution, type IForeignNeed } from '../../features/requirementResolution.js';
import { needsTheInstance } from '../../features/strictReferences.js';
import type { ICoActivation, IDeliveryContext, IDeliveryPlan, IOtherAppPackage, IOtherAppRecord, IRefusedPackage, IUnitScope } from './deliveryContext.js';

/**
 * @file The single entry of a delivery run: what a run of an app delivers. It reads the instance at
 * most once per run and hands it to the pure selection (selectDelivery, readDeliveryInstance):
 * - the feature ymls of the configuration tree, from the disk (MigrationService.featureYmlsInTree,
 *   the scan the writers use to find the folder of a feature). The disk also shows a run that broke
 *   after it wrote a feature yml, while the registries are still stale. The yml of a feature is
 *   written first, so such a feature counts as installed and the next run repairs it. A yml counts
 *   whether it builds or not, because the delivery rewrites it;
 * - every document the instance holds (ConfigurationDAO.getAll): its hid and bundle, to find the
 *   features whose whole objects already lie on the instance, and its unit and name for the
 *   requirements and the strict reference check;
 * - the test of a system object (isSystemHid), which needs no read.
 * The read happens only for a package that has a feature yml, declares `requires`, docks into a
 * bundle it does not own, or points at a hid that is neither its own, the record of its app, nor a
 * system object (needsTheInstance). Any other package has nothing the instance decides, so its
 * plan reads nothing. The plan reads through the delivery context of the review or the run
 * (deliveryContext.ts), which reads the instance once for every plan of the run.
 *
 * A feature of another installed app that a delivered unit needs is switched on in that app
 * (install, update and activation only). The plan finds the app among those whose manifest names
 * the bundle of the feature: exactly one whose consented package ships it. Every line that refuses
 * such a need names the app: busy, its package no longer matches its consent, lacks the feature,
 * cannot be read, or two apps ship it. Busy is transient (its run lock is held by another run, and
 * trying again may pass), so its refusal refuses the run whatever root reaches it, a feature on by
 * itself too (requirementResolution.ts). The plan of that app is its 'activate' run for the needed
 * features, made the same way, so what it needs is switched on before it. The plans further up the
 * run hand down the units their runs bring that the instance does not hold yet: an activation that
 * needs one of them is refused, because one run applies the units of a bundle together. When the
 * need closes a circle, the graph of `requires` names the circle. A plan of another app with
 * problems refuses every need on that app with its first line, the name of the app in front. So a
 * feature on by itself that needs it stays off, and a run that this refuses names every line of
 * that plan. When that plan has a transient problem (it met a busy app), the refusal shows its
 * first transient line instead and stays transient one app up, so it refuses the run. It brings the
 * first lasting line of that plan along, which still leaves a feature on by itself off. When that
 * plan is for several features, each is planned alone first: only the needs whose feature fails
 * alone are refused, with the lines of that plan, and the app is planned again for the rest. The
 * selection is made again with what the plan resolved and the packages of the other apps, and the
 * plan answers the activations, dependency first (coActivations), and the unit scope of the run,
 * which says whether the lines of the strict reference check refuse the run. An app that two plans
 * of the run switch on comes once, with the plan that selects what both need, where the order
 * allows it (activationOrder).
 *
 * Install, update, reapply, reconcile, the review answers and the later activation all plan
 * through here, so they agree on what is installed. A run refuses a plan with problems
 * (refuseProblemsOf) in its validation step. A reapply and a reconcile go on with the lines of the
 * strict reference check and write them as warnings (warnOfStrictLines).
 */

/** What a delivery run reads of the package: its documents. The callers select its migrations. */
export type IDeliveredPackage = Pick<IAppInstallationData, 'configurations'>;

/**
 * Whether a hid is a system object, as the core knows it without reading the tree: a configuration
 * the system provides (SystemConfigurationService.hasHid), or a widget type it registers in a
 * system bundle. A widget type an app delivers lies in the bundle of that app.
 */
export function isSystemHid(hid: string): boolean {
    const system = SystemConfigurationService.getInstance();
    if (system.hasHid(hid)) {
        return true;
    }
    if (!isHidOfType(hid, 'FieldWidgetType')) {
        return false;
    }
    const widgetType = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(hid);
    return widgetType !== undefined && system.hasHid(String(widgetType.bundle));
}

/** The apps of a bundle as the reader knows them: none. The delivery context of a run lists them. */
function noApps(): [] {
    return [];
}

/**
 * The instance as a delivery run reads it: the feature ymls on the disk, every document of the DAO
 * with the live key of each, and the test of a system object. It lists no app of any bundle.
 */
export async function readDeliveryInstance(): Promise<IDeliveryInstance> {
    const [featureYmls, documents] = await Promise.all([
        MigrationService.getInstance().featureYmlsInTree(),
        ConfigurationDAO.getInstance().getAll(),
    ]);
    return {
        featureYmls,
        live: new Set(documents.map((document) => liveKey(document._hid, document.bundle))),
        documents,
        isSystem: isSystemHid,
        appsOfBundle: noApps,
    };
}

/** The instance of a plan that reads nothing: it holds nothing but the system objects. */
function unreadInstance(): IDeliveryInstance {
    return { featureYmls: [], live: new Set(), documents: [], isSystem: isSystemHid, appsOfBundle: noApps };
}

/**
 * Refuses a run whose plan has problems: the structure of the package, the translation conflicts,
 * the choice of features, the requirements and, where they refuse the run, the lines of the strict
 * reference check. Called in the validation step of a run, before the first write, and before the
 * validation of the selected documents, which never runs on such a plan.
 */
export function refuseProblemsOf(plan: Pick<IDeliverySelection, 'problems'>): void {
    if (plan.problems.length > 0) {
        throw new AppError('badData', `The app cannot be delivered as asked:\n- ${plan.problems.join('\n- ')}`);
    }
}

/**
 * Writes the lines of the strict reference check of a plan as warnings: one line of the system
 * log, and each line through `log` where the run has a live document. Only a run the lines do not
 * refuse gets here with lines (strictLinesRefuse): a reapply and a reconcile. It is called once
 * every check of the validation has passed, so the run goes on. Logging never fails the run.
 *
 * @param appLabel the app as the operator knows it: its label, else its name
 */
export function warnOfStrictLines(plan: Pick<IDeliverySelection, 'strict'>, appLabel: string, log?: (line: string) => void): void {
    if (plan.strict.length === 0) {
        return;
    }
    for (const line of plan.strict) {
        log?.(`Warning: ${line}`);
    }
    try {
        SystemLogMessageService.getInstance().log({
            message: `The delivery of app ${JSON.stringify(appLabel)} went on with lines of the strict reference check, `
                + `which refuse an install, an update and an activation:\n- ${plan.strict.join('\n- ')}`,
            variant: 'warning',
            source: 'server',
            category: 'administration',
        });
    } catch {
        // Logging is bookkeeping.
    }
}

/** What every plan of one run shares: the delivery context, and the package of each other app, read once. */
interface IPlanRun {
    context: IDeliveryContext;
    packages: Map<string, Promise<IOtherAppPackage | IRefusedPackage>>;
}

/** A plan further up the run: its app, and the units its run brings that the instance does not hold yet (unitKey). */
interface IPlanFrame {
    app: string;
    brought: ReadonlySet<string>;
}

/** A unit of an app further up the run that a plan below needs. */
interface INeedUp {
    app: string;
    unit: IDeliveryUnit;
}

/** The plan of one app of the run, and the units of apps further up that it, or a plan it needs, needs. */
interface IAppPlan {
    plan: IDeliveryPlan;
    needsUp: Array<INeedUp>;
}

/** What the plan of one app of the run is made for. */
interface IPlanRequest {
    /** The hid of the app. */
    app: string;
    installation: IDeliveredPackage;
    ownBundle: string;
    run: DeliveryRun;
    chosen: unknown;
}

/**
 * How a need on another app is met: the app that ships it, an app further up the run, or the line
 * that refuses it, transient when the app is busy.
 */
type NeedAnswer =
    | { package: IOtherAppPackage }
    | { up: string }
    | { refused: (unit: string, feature: string) => string; transient?: boolean };

/** The app that ships the needed features, with the needs it meets, in the order found. */
interface IDeliverer {
    package: IOtherAppPackage;
    needs: Array<IForeignNeed>;
}

/** The activation plan of an app that delivers, for some features: its lines, and the answer for each need on them. */
interface IPlanThere {
    below: IAppPlan;
    /** The problems of the plan, each with the app in front. */
    lines: Array<string>;
    answers: Array<[IForeignNeed, ForeignResolution]>;
}

/** Plans an app that delivers for some features (planOfApp, planThere). */
type PlanThere = (hid: string, deliverer: IDeliverer, features: ReadonlyArray<string>) => Promise<IPlanThere>;

/** The plans of the features of an app that fail alone: each feature is planned on its own. */
async function failingAlone(hid: string, deliverer: IDeliverer, features: ReadonlyArray<string>, planThere: PlanThere): Promise<Array<IPlanThere>> {
    const failing: Array<IPlanThere> = [];
    for (const feature of features) {
        const alone = await planThere(hid, deliverer, [feature]);
        if (alone.lines.length > 0) {
            failing.push(alone);
        }
    }
    return failing;
}

/** What the units of a selection need of each other app the plan resolved: the features, and the units that need them. */
interface IAppNeeds {
    features: Array<string>;
    neededBy: Array<string>;
}

/**
 * The Busy line: a run cannot lock the app, so it cannot read its package either. The lock is held
 * by any other run of that app (an install, an update, a container action, another app's run that
 * switches on its features), so the line names none of them.
 */
function busyLine(label: string): string {
    return `${quoted(label)} is busy: another run of it is in flight — try again when it is done`;
}

/** Whether the package ships the feature yml of the need in its bundle. */
function ships(answer: IOtherAppPackage, need: IForeignNeed): boolean {
    const documents: ReadonlyArray<Readonly<Record<string, unknown>>> = answer.installation.configurations ?? [];
    return documents.some((document) => document.type === FEATURE_TYPE && String(document._hid) === need.feature && String(document.bundle) === need.bundle);
}

/** The package of another app, read once per run. */
function packageOf(app: IOtherAppRecord, planRun: IPlanRun): Promise<IOtherAppPackage | IRefusedPackage> {
    let read = planRun.packages.get(app.hid);
    if (read === undefined) {
        read = planRun.context.consentedPackage(app);
        planRun.packages.set(app.hid, read);
    }
    return read;
}

/**
 * The app that ships a needed feature, among the installed apps whose manifest names its bundle
 * (`candidates`). A busy one refuses, a package that cannot be used refuses with the end of its
 * line, and then exactly one package must ship the feature. An app further up the run is not read.
 * The packages are read at once, and judged in the order of the candidates.
 */
async function delivererOf(
    need: IForeignNeed,
    candidates: ReadonlyArray<IOtherAppRecord>,
    planRun: IPlanRun,
    above: ReadonlySet<string>,
    names: UnitNames,
): Promise<NeedAnswer> {
    const bundle = names.bundle(need.bundle);
    const up = candidates.find((candidate) => above.has(candidate.hid));
    if (up !== undefined) {
        return { up: up.hid };
    }
    const busy = candidates.find((candidate) => candidate.busy === true);
    if (busy !== undefined) {
        return { refused: () => busyLine(busy.label), transient: true };
    }
    const read = await Promise.all(candidates.map((candidate) => packageOf(candidate, planRun)));
    const answers: Array<IOtherAppPackage> = [];
    for (const [index, answer] of read.entries()) {
        if ('refused' in answer) {
            return { refused: (unit, feature) => `${unit} needs feature ${feature} of app ${quoted(candidates[index].label)}, ${answer.refused}` };
        }
        answers.push(answer);
    }
    const shippers = answers.filter((answer) => ships(answer, need));
    if (shippers.length > 1) {
        return { refused: (unit, feature) => `${unit} needs feature ${feature} of ${bundle}, which both ${quoted(shippers[0].app.label)} and ${quoted(shippers[1].app.label)} deliver — one feature has one app` };
    }
    if (shippers.length === 1) {
        return { package: shippers[0] };
    }
    const [first] = answers;
    if (first === undefined) {
        // Reached only when the list of apps changed while the plan read packages: then no
        // installed app delivers the bundle.
        return { refused: (unit, feature) => noDelivererLine(unit, feature, bundle) };
    }
    const app = quoted(first.app.label);
    return { refused: (unit, feature) => `${unit} needs feature ${feature} of app ${app}, which version ${escaped(first.version)} of ${app} does not deliver — update ${app} first` };
}

/**
 * The entries of the units a selection delivers: the cores that declare requires, then the selected
 * features, each by the hid of its yml.
 */
function deliveredEntriesOf(selection: IDeliverySelection): Array<{ unit: string; entries: ReadonlyArray<IAppReviewRequirement> }> {
    return [
        ...selection.requirements.map((core) => ({ unit: core.bundle, entries: core.requires })),
        ...selection.features.filter((feature) => feature.selected).map((feature) => ({ unit: feature.hid, entries: feature.requires })),
    ];
}

/** What the delivered units of a selection need of each of these apps: the features, and the units that need them. */
function appNeedsOf(selection: IDeliverySelection, apps: ReadonlySet<string>): Map<string, IAppNeeds> {
    const needs = new Map<string, IAppNeeds>();
    for (const { unit, entries } of deliveredEntriesOf(selection)) {
        for (const entry of entries) {
            if (entry.state !== 'coActivated' || entry.app === undefined || entry.feature === undefined || !apps.has(entry.app)) {
                continue;
            }
            const need = needs.get(entry.app) ?? { features: [], neededBy: [] };
            needs.set(entry.app, { features: _.uniq([...need.features, entry.feature]), neededBy: _.uniq([...need.neededBy, unit]) });
        }
    }
    return needs;
}

/** The units of apps further up the run that the delivered units of a selection need. */
function needsUpOf(selection: IDeliverySelection, above: ReadonlySet<string>): Array<INeedUp> {
    return deliveredEntriesOf(selection).flatMap(({ entries }) => entries
        .filter((entry) => entry.state === 'coActivated' && entry.app !== undefined && above.has(entry.app))
        .map((entry) => ({ app: String(entry.app), unit: entry.feature === undefined ? { bundle: entry.bundle } : { bundle: entry.bundle, feature: entry.feature } })));
}

/**
 * The units a plan brings that the instance does not hold yet: the core of an owned bundle whose
 * yml is not live, and every selected feature that is not installed.
 */
function broughtBy(selection: IDeliverySelection, configurations: ReadonlyArray<DeliveredDocument>, ownBundle: string, instance: IDeliveryInstance): Set<string> {
    const cores = [...ownedBundlesOf(configurations, ownBundle)].filter((bundle) => !instance.live.has(liveKey(bundle, undefined)) && !instance.isSystem(bundle));
    const features = selection.features.filter((feature) => feature.selected && feature.state !== 'installed');
    return new Set([...cores.map((bundle) => unitKey({ bundle })), ...features.map((feature) => unitKey({ bundle: feature.bundle, feature: feature.hid }))]);
}

/** The units the plans further up the run bring, each as delivered by its app. */
function broughtAbove(stack: ReadonlyArray<IPlanFrame>): Map<string, ForeignResolution> {
    const brought = new Map<string, ForeignResolution>();
    for (const frame of stack) {
        for (const unit of frame.brought) {
            if (!brought.has(unit)) {
                brought.set(unit, { state: 'coActivated', app: frame.app });
            }
        }
    }
    return brought;
}

/** Whether the plan of an activation selects every feature the plan of another one selects. */
function covers(activation: ICoActivation, other: ICoActivation): boolean {
    return other.plan.features
        .filter((feature) => feature.selected)
        .every((feature) => activation.plan.features.some((candidate) => candidate.hid === feature.hid && candidate.selected));
}

/** The apps an activation needs before it: those its plan switches on, theirs included. */
function appsNeededBy(activation: ICoActivation): Set<string> {
    return new Set(activation.plan.coActivations.map((below) => below.app));
}

/**
 * The activations of the other apps in the order they are applied: what an app needs before it.
 * An app comes once where its plans allow it. A plan that selects the features of every other plan
 * of the app stands for all of them, with every unit that needs them: at the first place of the app
 * when the apps it needs come before that place, else at its own later place when nothing between
 * needs the app. Otherwise, when two plans each switch on a feature the other does not, the app
 * comes in two parts, and the run holds its lock until its last part is done.
 */
function activationOrder(direct: ReadonlyArray<ICoActivation>): Array<ICoActivation> {
    const order: Array<ICoActivation> = [];
    const add = (activation: ICoActivation): void => {
        const parts = order.filter((earlier) => earlier.app === activation.app);
        const covering = parts.find((earlier) => covers(earlier, activation));
        if (covering !== undefined) {
            order[order.indexOf(covering)] = { ...covering, neededBy: _.uniq([...covering.neededBy, ...activation.neededBy]) };
            return;
        }
        if (parts.length === 0 || !parts.every((earlier) => covers(activation, earlier))) {
            order.push(activation);
            return;
        }
        const merged: ICoActivation = { ...activation, neededBy: _.uniq([...parts.flatMap((part) => part.neededBy), ...activation.neededBy]) };
        const first = order.indexOf(parts[0]);
        const before = order.slice(0, first);
        const between = order.slice(first).filter((entry) => entry.app !== activation.app);
        const needs = appsNeededBy(activation);
        if (between.every((entry) => !needs.has(entry.app))) {
            order.splice(0, order.length, ...before, merged, ...between);
        } else if (between.every((entry) => !appsNeededBy(entry).has(activation.app))) {
            order.splice(0, order.length, ...before, ...between, merged);
        } else {
            order.push(activation);
        }
    };
    for (const activation of direct) {
        activation.plan.coActivations.forEach(add);
        add(activation);
    }
    return order;
}

/**
 * The unit scope of a run: what its validation checks references and migration targets against,
 * and whether the lines of the strict reference check refuse the run.
 */
function scopeOf(selection: IDeliverySelection, ownBundle: string, coActivations: ReadonlyArray<ICoActivation>, run: DeliveryRun): IUnitScope {
    const { names, index, source } = selection.lens;
    return {
        ownBundle,
        unitOf: (hid) => index.unitOf(hid),
        allowedUnits: (unit) => allowedUnitsOf(unit, source),
        unitName: (unit) => names.unit(unit),
        coDelivered: coActivations.flatMap((activation) => activation.plan.configurations),
        strictRefuses: strictLinesRefuse(run),
    };
}

/** The instance as the plan of one app of the run sees it: read when the package needs it, with the other apps of a bundle. */
async function instanceOfPlan(configurations: ReadonlyArray<DeliveredDocument>, request: IPlanRequest, context: IDeliveryContext): Promise<IDeliveryInstance> {
    const read = needsTheInstance(configurations, request.ownBundle, isSystemHid, request.app) ? await context.instance() : unreadInstance();
    return { ...read, appsOfBundle: (bundle) => context.appsOfBundle(bundle).filter((other) => other.hid !== request.app) };
}

/** The unit a requiring hid names: a feature of the package, or the core of a bundle. */
function requiringUnitOf(hid: string, selection: IDeliverySelection): IDeliveryUnit {
    const feature = selection.features.find((candidate) => candidate.hid === hid);
    return feature === undefined ? { bundle: hid } : { bundle: feature.bundle, feature: hid };
}

/**
 * Plan one app of the run, by the rule of the file header. `stack` holds the plans further up the
 * run, the app of the run first.
 */
async function planOfApp(request: IPlanRequest, planRun: IPlanRun, stack: ReadonlyArray<IPlanFrame>): Promise<IAppPlan> {
    const { app, ownBundle, run, chosen } = request;
    const configurations = request.installation.configurations ?? [];
    const instance = await instanceOfPlan(configurations, request, planRun.context);
    const above = new Set(stack.map((frame) => frame.app));
    const fromAbove = broughtAbove(stack);
    const select = (foreign: ReadonlyMap<string, ForeignResolution>, coActivations: ReadonlyArray<ICoActivation>): IDeliverySelection => selectDelivery({
        configurations, ownBundle, run, chosen, instance, foreign,
        coActivated: coActivations.map((activation) => ({ configurations: activation.installation.configurations ?? [], selected: activation.plan.configurations, ownBundle: activation.bundle })),
    });
    // The problems of the activation plans of other apps, each list with the app in front. A need on
    // such an app is refused with a line of its list (planThere). When that refuses the run, every
    // line of the list is named.
    const refusedBelow: Array<Array<string>> = [];
    const finished = (selection: IDeliverySelection, coActivations: Array<ICoActivation>, needsUp: Array<INeedUp>): IAppPlan => ({
        plan: {
            ...selection,
            problems: _.uniq([...selection.problems, ...refusedBelow.filter((lines) => lines.some((line) => selection.problems.includes(line))).flat()]),
            coActivations,
            scope: scopeOf(selection, ownBundle, coActivations, run),
        },
        needsUp,
    });

    const first = select(fromAbove, []);
    if (!switchesOnOtherApps(run) || first.foreignNeeds.length === 0) {
        return finished(first, [], needsUpOf(first, above));
    }

    // Who delivers each need. A need on an app further up the run is that plan's to refuse.
    const names = first.lens.names;
    const resolutions = new Map(fromAbove);
    const deliverers = new Map<string, IDeliverer>();
    for (const need of first.foreignNeeds) {
        const candidates = planRun.context.appsOfBundle(need.bundle).filter((other) => other.hid !== app && other.installed);
        const found = await delivererOf(need, candidates, planRun, above, names);
        if ('refused' in found) {
            resolutions.set(unitKey(need), { state: 'refused', lineFor: found.refused, ...found.transient === true ? { transient: true } : {} });
        } else if ('up' in found) {
            resolutions.set(unitKey(need), { state: 'coActivated', app: found.up });
        } else {
            const deliverer = deliverers.get(found.package.app.hid) ?? { package: found.package, needs: [] };
            deliverers.set(found.package.app.hid, { ...deliverer, needs: [...deliverer.needs, need] });
        }
    }

    // The activation plan of an app that delivers, for these features, and the answer for each need
    // on them: refused when that plan needs a unit of this app that is off and that this run does
    // not bring, refused too when it needs a unit only this run brings, a line of that plan when it
    // has problems (its first transient line when it has one, else its first line), else
    // coActivated.
    const frame: IPlanFrame = { app, brought: broughtBy(first, configurations, ownBundle, instance) };
    const planThere: PlanThere = async (hid, deliverer, features) => {
        const { installation, app: other } = deliverer.package;
        const below = await planOfApp({ app: hid, installation, ownBundle: other.bundle, run: 'activate', chosen: features }, planRun, [...stack, frame]);
        const mine = below.needsUp.filter((up) => up.app === app);
        const source = requirementSourceOf({
            packages: [configurations, installation.configurations ?? [], ...below.plan.coActivations.map((activation) => activation.installation.configurations ?? [])],
            documents: instance.documents,
        });
        const lines = below.plan.problems.map((problem) => `app ${quoted(other.label)}: ${problem}`);
        const transientAt = below.plan.problems.findIndex((problem) => below.plan.transient.includes(problem));
        const lastingAt = below.plan.problems.findIndex((problem) => !below.plan.transient.includes(problem));
        const answers = deliverer.needs.filter((need) => features.includes(need.feature)).map((need): [IForeignNeed, ForeignResolution] => {
            const requiring = need.requiredBy.map((unit) => requiringUnitOf(unit, first));
            const notBrought = mine.find((up) => !frame.brought.has(unitKey(up.unit)));
            if (notBrought !== undefined) {
                // A unit of this app that is off, and that this run does not switch on.
                return [need, {
                    state: 'refused',
                    lineFor: (unit, feature) => `${unit} needs feature ${feature} of app ${quoted(other.label)}, which needs ${names.unit(notBrought.unit)}, `
                        + 'which is off and which this run does not switch on — switch it on first, then run this again',
                }];
            }
            const bringsOnly = mine.find((up) => !requiring.some((unit) => allowedUnitsOf(up.unit, source).has(unitKey(unit))));
            if (bringsOnly !== undefined) {
                return [need, {
                    state: 'refused',
                    lineFor: (unit, feature) => `${unit} needs feature ${feature} of app ${quoted(other.label)}, which needs ${names.unit(bringsOnly.unit)} that this run only brings — `
                        + `install without ${unit} first, then switch it on`,
                }];
            }
            // Nothing, or only a circle, which the graph of `requires` names.
            if (lines.length === 0) {
                return [need, { state: 'coActivated', app: hid }];
            }
            if (transientAt < 0) {
                return [need, { state: 'refused', lineFor: () => lines[0] }];
            }
            // A plan that met a busy app answers transient with its first transient line, and
            // brings its first lasting line along, if it has one.
            return [need, { state: 'refused', lineFor: () => lines[transientAt], transient: true, ...lastingAt < 0 ? {} : { lastingLine: lines[lastingAt] } }];
        });
        return { below, lines, answers };
    };

    // Plan each app that delivers, then select again with what was resolved. A refusal stays for
    // every later round. A unit that stays off in the second selection may need less of an app:
    // that app is planned again for what is left. Each round, `needs` holds only features of
    // `wanted`, so `wanted` shrinks until it settles, at worst to nothing.
    let wanted = new Map([...deliverers].map(([hid, deliverer]) => [hid, deliverer.needs.map((need) => need.feature)]));
    for (;;) {
        const foreign = new Map(resolutions);
        const planned: Array<{ deliverer: IDeliverer; below: IAppPlan }> = [];
        const narrowed = new Map<string, Array<string>>();
        for (const [hid, features] of wanted) {
            const deliverer = deliverers.get(hid);
            if (deliverer === undefined) {
                continue;
            }
            const there = await planThere(hid, deliverer, features);
            const failing = there.lines.length > 0 && features.length > 1 ? await failingAlone(hid, deliverer, features, planThere) : [];
            if (failing.length > 0 && failing.length < features.length) {
                // A need whose feature fails alone is refused with the lines of that plan. The app
                // is planned again for the rest: a feature on by itself that adds a need there,
                // which fails, does not refuse what the other units need of that app.
                for (const alone of failing) {
                    refusedBelow.push(alone.lines);
                    alone.answers.forEach(([need, answer]) => resolutions.set(unitKey(need), answer));
                }
                const refused = new Set(failing.flatMap((alone) => alone.answers.map(([need]) => need.feature)));
                narrowed.set(hid, features.filter((feature) => !refused.has(feature)));
                continue;
            }
            if (there.lines.length > 0) {
                refusedBelow.push(there.lines);
            }
            let activates = false;
            for (const [need, answer] of there.answers) {
                foreign.set(unitKey(need), answer);
                if (answer.state === 'refused') {
                    resolutions.set(unitKey(need), answer);
                } else {
                    activates = true;
                }
            }
            if (activates) {
                planned.push({ deliverer, below: there.below });
            }
        }
        if (narrowed.size > 0) {
            wanted = new Map([...wanted].map(([hid, features]) => [hid, narrowed.get(hid) ?? features]));
            continue;
        }

        const activationOf = (entry: { deliverer: IDeliverer; below: IAppPlan }, neededBy: Array<string>): ICoActivation => ({
            app: entry.deliverer.package.app.hid,
            label: entry.deliverer.package.app.label,
            version: entry.deliverer.package.version,
            bundle: entry.deliverer.package.app.bundle,
            installation: entry.deliverer.package.installation,
            plan: entry.below.plan,
            neededBy,
        });
        const second = select(foreign, activationOrder(planned.map((entry) => activationOf(entry, []))));
        const needs = appNeedsOf(second, new Set(deliverers.keys()));
        const settled = needs.size === wanted.size && [...needs].every(([hid, need]) => _.isEqual([...need.features].sort(), [...(wanted.get(hid) ?? [])].sort()));
        if (settled) {
            const direct = planned.map((entry) => activationOf(entry, needs.get(entry.deliverer.package.app.hid)?.neededBy ?? []));
            const fromBelow = planned.flatMap((entry) => entry.below.needsUp.filter((up) => up.app !== app));
            return finished(second, activationOrder(direct), [...needsUpOf(second, above), ...fromBelow]);
        }
        wanted = new Map([...needs].map(([hid, need]) => [hid, need.features]));
    }
}

/**
 * Plan the delivery of a package for one run of the app whose manifest names `ownBundle`, by the
 * rule of the file header. `chosen` is the choice of features as the request carries it,
 * unchecked. `context` is the delivery context of the review or the run (deliveryContext.ts).
 * Throws nothing: the problems are returned, and the caller refuses the run with them before the
 * first write.
 */
export async function planDelivery(
    installation: IDeliveredPackage,
    ownBundle: string,
    run: DeliveryRun,
    chosen: unknown,
    context: IDeliveryContext,
): Promise<IDeliveryPlan> {
    const { plan } = await planOfApp({ app: context.runner, installation, ownBundle, run, chosen }, { context, packages: new Map() }, []);
    return plan;
}
