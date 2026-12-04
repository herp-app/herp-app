import _ from 'lodash';
import type { IAppCoActivation, IAppFeatureActivation } from 'herp-types';
import type AppService from '../AppService.js';
import type App from '../model/App.js';
import AppError from '../AppError.js';
import AppInstallDocumentService from '../live/AppInstallDocument.js';
import { announceAppState } from '../live/appState.js';
import { runStep } from '../live/runStep.js';
import { PACKAGE_READ_TIMEOUT_MS } from '../package/installationSource.js';
import type { MigrationProgress } from '../../migrations/MigrationExecutor.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import type { SystemLogVariant } from '../../systemLogMessages/SystemLogMessageError.js';
import { errorMessage } from '../../utils/errorMessage.js';
import { escaped, quoted } from '../../features/deliveryMessages.js';
import type { ICoDeliveredPackage, IDeliveryInstance, IDeliverySelection } from '../../features/deliverySelection.js';
import { appConfigurationChanges } from './appConfigurationChanges.js';
import { applyAppConfigurations } from './applyAppConfigurations.js';
import { consentedInstallation, type IConsentRefusals } from './consentedInstallation.js';
import { readDeliveryInstance } from './deliveryPlan.js';
import type { ICoActivation, IDeliveryContext, IDeliveryPlan, IOtherAppPackage, IOtherAppRecord, IRefusedPackage } from './deliveryContext.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';

/**
 * @file The activation of features of other apps that a run needs, the part that knows the apps of
 * this core. A review or a run plans through a delivery context (deliveryContextOf):
 * - it reads the instance once, however often the plans of the run ask, the plans of other apps
 *   included;
 * - it lists the apps whose manifest names a bundle, installed or not, without the app whose run
 *   plans;
 * - it reads the package of another app under that app's consent (consentedInstallation.ts). The
 *   ask of an app the core does not run, over its endpoint, gets the timeout of a read that must not
 *   keep a run waiting (PACKAGE_READ_TIMEOUT_MS). A managed app's package is read from its image. A
 *   package that no longer matches the consent, has a consent of the old format, or cannot be read
 *   is no error of the core: the context answers the end of the line that refuses it, naming the app
 *   (update it first, or its package cannot be read, with the reason of a failed read and the
 *   waiting version escaped), and the plan puts the unit that needs it in front.
 * A review takes no lock. The review answers what the activations of the other apps would apply
 * (coActivationReviewsOf): their features, their documents and what applying each would change.
 * Nothing of the other apps is written by a review.
 *
 * A run (install, update, activation) locks each installed app the context lists before it reads
 * its package (AppService.holdAlso), one app at a time. It never waits: an app it cannot lock is
 * listed busy, and the plan refuses a need on that app with a line that names it. Busy is
 * transient, so that line refuses the run also for a feature on by itself, which never stays off
 * for it: try again when the other run is done. Right after the plan the run lets go of the apps
 * the plan does not switch on (releaseUnchosen), and of every lock it still holds when it ends, on
 * every path (releaseAll). A reapply and a reconcile switch on no feature of another app, so they
 * read no package of one and take the context of a review, which locks no other app. Before its
 * first write the run validates the part of each other app with the parts before it
 * (validateCoActivations), and its own documents with all of them (coDeliveredOf). In its step
 * 'dependencies' it applies each part, dependency first (applyCoActivations): the activation
 * selection of that app, without migrations, its record and consent untouched. An app comes once
 * where the plan can order it so, else in two parts (deliveryPlan.ts, activationOrder). When its
 * last part is done, what the run switched on there is logged to the live document and the system
 * log, the app is announced (app:state) and its lock is let go, before the next app and before the
 * run's own part. A part that breaks ends the run with a line that says to reapply that app and
 * then run again, after every app whose part is done is logged and announced. The run answers one
 * entry per app it switched on features of, and the review one entry per app too. Every run logs
 * the features that stay off because what they need cannot be met (logWithheld): its own to its
 * live document, and those of another app's part to its live document and the system log.
 */

/**
 * How a delivery context treats the other apps: a review only reads them, a run locks each
 * installed one it lists before it reads its package.
 */
export type DeliveryContextMode = 'review' | 'run';

/** The delivery context of a run: the locks of the other apps it holds, which the run lets go of. */
export interface IRunDeliveryContext extends IDeliveryContext {
    /** The apps whose lock the context holds. */
    held(): ReadonlyArray<string>;
    /** Lets go of the lock of this app. Nothing when the context does not hold it. */
    release(app: string): void;
    /** Lets go of every lock the context holds. */
    releaseAll(): void;
}

/** The refusals of the consent gate for the package of another app, as the end of a line that names it. */
function otherAppRefusals(label: string): IConsentRefusals {
    const app = JSON.stringify(label);
    return {
        notInstalled: 'which is not installed',
        legacyFormat: `whose consent on record has an older format, so nothing can be checked against it — update ${app} first`,
        changed: (pending) => `whose package no longer matches what was installed — update ${app} first${pending === undefined ? '' : ` (version ${escaped(pending)} is waiting)`}`,
        unreadable: (reason) => `whose package cannot be read: ${escaped(reason)}`,
    };
}

/** An app of this core as a delivery context lists it. */
function recordOf(app: App): IOtherAppRecord {
    return {
        hid: app._hid.toString(),
        label: String(app.values.label ?? app.name),
        bundle: String(app.bundle),
        installed: app.values.installed === true,
    };
}

/** The package of another app under its consent, or the end of the line that refuses it. */
async function consentedPackageOf(service: AppService, app: IOtherAppRecord): Promise<IOtherAppPackage | IRefusedPackage> {
    try {
        const { installation, version } = await consentedInstallation(service, app.hid, otherAppRefusals(app.label), { timeout: PACKAGE_READ_TIMEOUT_MS });
        return { app, version, installation };
    } catch (error) {
        if (error instanceof AppError) {
            return { refused: error.message };
        }
        throw error;
    }
}

/**
 * The delivery context of a review or a run of `app`, by the rule of the file header. `mode` says
 * how the context treats the other apps: in a review it only reads them and locks none, so its
 * release does nothing. In a run it locks each installed app it lists, once, and lists one it
 * cannot lock as busy.
 */
export function deliveryContextOf(service: AppService, app: App, mode: DeliveryContextMode): IRunDeliveryContext {
    const runner = app._hid.toString();
    const label = String(app.values.label ?? app.name);
    let read: Promise<IDeliveryInstance> | undefined;
    const releases = new Map<string, () => void>();
    const busy = new Set<string>();

    /** The record of an app as a run lists it: locked by this run when it can be, else busy. */
    const locked = (other: IOtherAppRecord): IOtherAppRecord => {
        if (mode === 'review' || !other.installed) {
            return other;
        }
        if (!releases.has(other.hid) && !busy.has(other.hid)) {
            const release = service.holdAlso(other.hid, label);
            if (release === undefined) {
                busy.add(other.hid);
            } else {
                releases.set(other.hid, release);
            }
        }
        return busy.has(other.hid) ? { ...other, busy: true } : other;
    };

    const release = (other: string): void => {
        releases.get(other)?.();
        releases.delete(other);
    };

    return {
        runner,
        instance: () => {
            read ??= readDeliveryInstance();
            return read;
        },
        appsOfBundle: (bundle) => service.allApps
            .filter((other) => String(other.bundle) === bundle && other._hid.toString() !== runner)
            .map(recordOf)
            .map(locked),
        consentedPackage: (other) => consentedPackageOf(service, other),
        held: () => [...releases.keys()],
        release,
        releaseAll: () => [...releases.keys()].forEach(release),
    };
}

/** The apps a plan switches on, those its activations switch on included. */
function switchedOnBy(plan: Pick<IDeliveryPlan, 'coActivations'>): Set<string> {
    return new Set(plan.coActivations.flatMap((activation) => [activation.app, ...switchedOnBy(activation.plan)]));
}

/** Lets go, right after the plan, of the apps the run locked to read them and does not switch on. */
export function releaseUnchosen(context: IRunDeliveryContext, plan: Pick<IDeliveryPlan, 'coActivations'>): void {
    const chosen = switchedOnBy(plan);
    context.held().filter((app) => !chosen.has(app)).forEach((app) => context.release(app));
}

/** The features a plan switches on: those it delivers that are not installed. */
function switchedOnFeaturesOf(plan: Pick<IDeliverySelection, 'features'>): Array<{ hid: string; name: string }> {
    return plan.features.filter((feature) => feature.selected && feature.state !== 'installed').map((feature) => ({ hid: feature.hid, name: feature.name }));
}

/**
 * What the other apps of a run deliver before it, for the validation of the documents after them
 * (validateAppConfigurations, option coDelivered): per activation its whole package and its selection.
 */
export function coDeliveredOf(activations: ReadonlyArray<ICoActivation>): Array<ICoDeliveredPackage> {
    return activations.map((activation) => ({
        configurations: activation.installation.configurations ?? [],
        selected: activation.plan.configurations,
        ownBundle: activation.bundle,
    }));
}

/**
 * Validates the parts of other apps a run switches on, before its first write, dependency first:
 * each with its whole package and with the parts before it. A refusal names the app.
 */
export async function validateCoActivations(plan: Pick<IDeliveryPlan, 'coActivations'>): Promise<void> {
    for (const [index, activation] of plan.coActivations.entries()) {
        try {
            await validateAppConfigurations(activation.plan.configurations, activation.bundle, {
                package: activation.installation.configurations,
                coDelivered: coDeliveredOf(plan.coActivations.slice(0, index)),
            });
        } catch (error) {
            if (error instanceof AppError) {
                throw new AppError(error.status, `app ${quoted(activation.label)}: ${error.message}`);
            }
            throw error;
        }
    }
}

/** Where a run reports the parts of other apps it applies. */
export interface ICoActivationReport {
    /** The app whose run switches the features on. */
    app: App;
    /** The run, as the system log names it: 'install', 'update' or 'activation'. */
    run: string;
    /** Each applied operation, as the run reports its own. */
    onOperation?: MigrationProgress;
    /** The live document of the run, when it has one. */
    log?: (line: string, level?: 'info' | 'error') => void;
}

/** A line of the system log about the part of another app. Logging never fails the run. */
function systemLog(message: string, variant: SystemLogVariant): void {
    try {
        SystemLogMessageService.getInstance().log({ message, variant, source: 'server', category: 'administration', details: 'app dependencies' });
    } catch {
        // Logging is bookkeeping.
    }
}

/**
 * Applies the parts of other apps a run switches on, dependency first, by the rule of the file
 * header. An app the plan switches on in two parts keeps its lock until its last part is done, and
 * is logged and announced then, with what both parts switched on. A part that breaks ends the run
 * with the line that says to reapply that app and then run again. Every app whose part is done is
 * logged and announced first, the app of the broken part too. Answers what it switched on, one
 * entry per app.
 */
export async function applyCoActivations(
    service: AppService,
    context: IRunDeliveryContext,
    plan: Pick<IDeliveryPlan, 'coActivations'>,
    report: ICoActivationReport,
): Promise<NonNullable<IAppFeatureActivation['alsoActivated']>> {
    /** The features switched on so far, by app, with the label of the app. */
    const switched = new Map<string, { label: string; features: Array<{ hid: string; name: string }> }>();
    /** The apps that are logged and announced. */
    const finished = new Set<string>();
    /** The lines of the features of the other apps that stay off, each written once. */
    const withheld = new Set<string>();
    const runner = quoted(String(report.app.values.label ?? report.app.name));
    /** Logs what this run switched on in an app and announces the app (app:state), once. */
    const finish = (app: string): void => {
        if (finished.has(app)) {
            return;
        }
        finished.add(app);
        const done = switched.get(app);
        if (done !== undefined) {
            const line = `Switched on ${done.features.map((feature) => quoted(feature.name)).join(', ')} of ${quoted(done.label)}`;
            report.log?.(line);
            systemLog(`${line}, which the ${report.run} of ${runner} needs.`, 'info');
        }
        announceAppState(app);
    };
    for (const [index, activation] of plan.coActivations.entries()) {
        const other = service.requireAppById(activation.app);
        const earlier = switched.get(activation.app)?.features ?? [];
        const features = switchedOnFeaturesOf(activation.plan).filter((feature) => !earlier.some((done) => done.hid === feature.hid));
        const label = quoted(activation.label);
        try {
            await applyAppConfigurations(
                { name: other.name, bundle: activation.bundle },
                activation.plan.configurations,
                report.onOperation,
                { package: activation.installation.configurations },
            );
        } catch (error) {
            const line = `${label} was switched on only in part: reapply ${label}, then run this again`;
            // The configuration of these apps changed: open pages of them load again.
            [...switched.keys()].forEach(finish);
            report.log?.(`${label}: ${errorMessage(error)}`, 'error');
            systemLog(`${line}. The ${report.run} of ${runner} needed it, and its part broke: ${errorMessage(error)}`, 'error');
            finish(activation.app);
            throw new AppError('badData', line);
        }
        switched.set(activation.app, { label: activation.label, features: [...earlier, ...features] });
        logWithheld(activation.plan, (line) => {
            if (!withheld.has(line)) {
                withheld.add(line);
                report.log?.(line);
                systemLog(line, 'warning');
            }
        }, activation.label);
        if (!plan.coActivations.slice(index + 1).some((later) => later.app === activation.app)) {
            finish(activation.app);
            context.release(activation.app);
        }
    }
    return [...switched].map(([app, { features }]) => ({ app, features: features.map((feature) => feature.hid) }));
}

/**
 * The step 'dependencies' of an install, update or activation: the parts of other apps the plan
 * switches on (applyCoActivations), reported to the live document of the run. `onOperation` sees
 * each applied operation after the live document, when a caller watches too. A plan that switches
 * on nothing of another app has no such step and answers nothing. Answers what the step switched
 * on, one entry per app.
 */
export async function dependenciesStep(
    service: AppService,
    context: IRunDeliveryContext,
    plan: Pick<IDeliveryPlan, 'coActivations'>,
    app: App,
    run: 'install' | 'update' | 'activation',
    onOperation?: MigrationProgress,
): Promise<NonNullable<IAppFeatureActivation['alsoActivated']>> {
    if (plan.coActivations.length === 0) {
        return [];
    }
    const appHid = app._hid.toString();
    const live = AppInstallDocumentService.getInstance();
    return runStep(appHid, 'dependencies', () => applyCoActivations(service, context, plan, {
        app,
        run,
        onOperation: (event) => {
            live.operation(appHid, event);
            onOperation?.(event);
        },
        log: (line, level) => live.log(appHid, line, level),
    }));
}

/**
 * Writes the features a run leaves off: on by themselves (on by default, or already there because a
 * whole object of theirs lies on the instance), they stay off because something they need cannot be
 * met. Each line names what cannot be met as the feature's own requires say it, also when it lies
 * with a feature it switches on, and the app (`appLabel`) when the features are not the run's own.
 */
export function logWithheld(plan: Pick<IDeliverySelection, 'features' | 'withheld'>, log: (line: string) => void, appLabel?: string): void {
    const of = appLabel === undefined ? '' : ` of ${quoted(appLabel)}`;
    for (const feature of plan.features.filter((candidate) => plan.withheld.has(candidate.hid))) {
        const problems = (feature.requires ?? []).flatMap((entry) => (entry.state === 'refused' && entry.problem !== undefined ? [entry.problem] : []));
        log(`Feature ${quoted(feature.name)}${of} stays off: ${problems.length > 0 ? problems.join(' | ') : 'a feature it switches on needs what cannot be met'}`);
    }
}

/**
 * What the activations of other apps a plan needs would apply, for its review, dependency first, one
 * entry per app at its first place: its features with their state, the documents of its activation
 * and what applying each would change (changes[i] belongs to configurations[i]). An app the plan
 * switches on in two parts shows what both parts switch on, with the units that need either. Its
 * documents are those of its parts in their order, and a document a later part applies alike is
 * listed once. It writes nothing.
 */
export async function coActivationReviewsOf(plan: Pick<IDeliveryPlan, 'coActivations'>): Promise<Array<IAppCoActivation>> {
    const reviews: Array<IAppCoActivation> = [];
    for (const app of _.uniq(plan.coActivations.map((activation) => activation.app))) {
        const parts = plan.coActivations.filter((activation) => activation.app === app);
        const last = parts[parts.length - 1];
        const configurations: IAppCoActivation['configurations'] = [];
        const changes: IAppCoActivation['changes'] = [];
        for (const part of parts) {
            const partChanges = await appConfigurationChanges(part.plan.configurations, part.bundle, undefined, { package: part.installation.configurations });
            part.plan.configurations.forEach((document, index) => {
                if (!configurations.some((listed) => _.isEqual(listed, document))) {
                    configurations.push(document);
                    changes.push(partChanges[index]);
                }
            });
        }
        reviews.push({
            app,
            label: last.label,
            version: last.version,
            neededBy: _.uniq(parts.flatMap((part) => part.neededBy)),
            // A feature as the first part that switches it on shows it, else as the last part does.
            features: last.plan.features.map((feature) => parts
                .map((part) => part.plan.features.find((candidate) => candidate.hid === feature.hid && candidate.selected))
                .find((selected) => selected !== undefined) ?? feature),
            configurations,
            changes,
        });
    }
    return reviews;
}
