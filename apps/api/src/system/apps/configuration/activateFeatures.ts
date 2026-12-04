import type { IAppFeatureActivation, IAppReviewData } from 'herp-types';
import type { MigrationProgress } from '../../migrations/MigrationExecutor.js';
import type AppService from '../AppService.js';
import AppInstallDocumentService, { ACTIVATION_STEPS, stepsOfRun } from '../live/AppInstallDocument.js';
import { runStep } from '../live/runStep.js';
import { applyAppConfigurations } from './applyAppConfigurations.js';
import { appConfigurationChanges } from './appConfigurationChanges.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';
import { planDelivery, refuseProblemsOf } from './deliveryPlan.js';
import { consentedInstallation, type IConsentRefusals } from './consentedInstallation.js';
import {
    coActivationReviewsOf, coDeliveredOf, deliveryContextOf, dependenciesStep, logWithheld, releaseUnchosen, validateCoActivations,
} from './coActivation.js';
import { selectionOf } from '../install/installInfo.js';
import { ACTIVATION_SWITCHES_ON_NOTHING } from '../../features/deliverySelection.js';

/**
 * @file The later activation of features: switch on features of an installed app without a new
 * version. It is built on the reapply (reapplyConfiguration.ts):
 * - the app must be installed, and its package must hash to the consent on record under the
 *   installed version (consentedInstallation.ts, the gate the reapply uses too). A package that no
 *   longer does is refused: when a newer version waits, the operator updates first and the update
 *   review offers its features; when none waits, the package changed without a new version;
 * - the selection is the core, the installed features, the features already there (a whole object
 *   of the feature already lies on the instance, so it counts as installed) and the chosen ones
 *   (deliveryPlan, run 'activate'). At least one chosen feature must be off or already there: the
 *   activation writes its yml. A feature already there gets its yml and the package state of its
 *   objects, without migrations;
 * - the selection is checked and applied like any run. The installed units are applied again, so
 *   an activation also repairs their drift, as a reapply does.
 * It runs no migration and marks none: the yml state of a feature is its target, as at a fresh
 * install. It writes no permission, role, record or consent. The review (getFeatureInfo) answers
 * the features with their state and the changes of the selection, and re-arms no consent. Without a
 * choice it never refuses for switching on nothing: it shows the state, also when a feature already
 * there pulls in one that is off. A choice, also an empty one, is refused for it when its plan
 * switches on a feature though no chosen one does, as the run is. AppService runs the activation
 * under the run lock of the app. The review writes nothing and takes no lock, like the install and
 * update reviews. The resolver checks the install permission, as switching on a feature has no
 * permission of its own.
 * A feature of another app that a chosen feature needs is planned in that app (coActivation.ts),
 * and the review lists it under alsoActivates. The activation holds the lock of that app from the
 * plan on, validates its part and then the selection with it, applies its part first (no
 * migration, its record and consent untouched), lets go of its lock, applies the selection, and
 * answers what it switched on there (alsoActivated). Every lock it still holds is let go when it
 * ends, on every path.
 *
 * The activation writes the live document of the app, as an install and an update do
 * (AppInstallDocument.ts, ACTIVATION_STEPS): an open page watches its steps, its operations and its
 * log. The refusals before the plan (the run lock, the consent) and a plan that throws only refuse,
 * and the request answers them. The live document starts right after the plan and first names the
 * features already there that stay off because what they need cannot be met. The step
 * 'validation' refuses a problem of the plan with its line and validates the parts of other apps
 * and the selection. The step 'dependencies', which only an activation that switches on something
 * of another app shows, applies those parts (dependenciesStep). The step 'configuration' applies
 * the selection. A step that breaks ends the run as failed with its reason, and the request answers
 * the same error. The answer of a finished run stays `{ activated, alsoActivated }`.
 */

/** The refusals of the consent gate for the review and the run of an activation. */
const ACTIVATION_REFUSALS: IConsentRefusals = {
    notInstalled: 'The app is not installed. Install it and choose its features in the install review.',
    legacyFormat: 'The consent on record predates the current integrity format, so nothing can be verified against it. '
        + 'The next reviewed update records it again, and features can be switched on from then on.',
    changed: (pending) => (pending !== undefined
        ? `The package of this app no longer matches what was installed: version ${pending} is waiting. `
            + 'Please update first: the update review offers its features.'
        : 'The package of this app no longer matches what was installed, and no newer version is waiting. '
            + 'The package changed without a new version: raise the version and go through the update, whose review offers its features.'),
};

/**
 * What switching on the chosen features would apply, for the review before the activation. The
 * answer describes the run: `configurations` and `changes` are the selection (changes[i] belongs to
 * configurations[i]), `features` lists every feature of the package with its state and its requires
 * resolved, `requirements` the cores that declare requires, and `alsoActivates` the features of
 * other apps the activation switches on first, each key only when it has something. Without a
 * choice it shows the state of the features and is never refused for switching on nothing. A choice
 * that switches on nothing yet shows what is installed. A choice that switches on nothing itself
 * while its plan switches on a feature is refused like the run. It runs no migration and grants
 * nothing, so `migrations` is empty and the permissions are left out. It writes nothing.
 */
export async function getFeatureInfo(service: AppService, id: string, chosen?: Array<string>): Promise<IAppReviewData> {
    const { app, installation, version } = await consentedInstallation(service, id, ACTIVATION_REFUSALS);
    const plan = await planDelivery(installation, app.bundle, 'activate', chosen, deliveryContextOf(service, app, 'review'));
    // Without a choice the review shows the state of the features, also when a feature already
    // there pulls in one that is off. A choice that switches on nothing yet is shown too: it is where
    // the operator starts choosing. A choice whose plan switches on a feature, though no chosen one
    // does, is refused like the run.
    const switchesOn = plan.features.some((feature) => feature.selected && feature.state === 'off');
    const keepsSwitchesOnNothing = chosen !== undefined && switchesOn;
    refuseProblemsOf({ problems: plan.problems.filter((problem) => keepsSwitchesOnNothing || problem !== ACTIVATION_SWITCHES_ON_NOTHING) });
    const alsoActivates = await coActivationReviewsOf(plan);

    const { releases: _releases, permissions: _permissions, userRolePermissions: _userRolePermissions, ...manifest } = installation;
    return {
        ...manifest,
        configurations: plan.configurations,
        releaseNotes: [],
        releaseImages: [],
        migrations: [],
        version,
        installedVersion: version,
        changes: await appConfigurationChanges(plan.configurations, app.bundle, undefined, { package: installation.configurations }),
        ...selectionOf(plan),
        ...alsoActivates.length > 0 ? { alsoActivates } : {},
    };
}

/**
 * Switch on the chosen features of an installed app, by the steps of the file header. Refused before
 * the first write when the package no longer matches the consent, when no chosen feature is off or
 * already there, or when the selection or the part of another app it needs does not validate. Each
 * applied operation, those of the other apps included, goes to the live document of the app, and
 * then to `onOperation` when the caller watches too.
 */
export async function activateFeatures(
    service: AppService,
    id: string,
    features: Array<string>,
    onOperation?: MigrationProgress,
): Promise<IAppFeatureActivation> {
    const { app, installation } = await consentedInstallation(service, id, ACTIVATION_REFUSALS);
    const context = deliveryContextOf(service, app, 'run');
    try {
        const plan = await planDelivery(installation, app.bundle, 'activate', features, context);
        releaseUnchosen(context, plan);

        // From here on the activation writes. Everything above only refuses, and a refused request
        // is answered directly. So the live document starts here, as an install's does.
        const appHid = app._hid.toString();
        const live = AppInstallDocumentService.getInstance();
        live.start(appHid, app.name, stepsOfRun(ACTIVATION_STEPS, plan.coActivations.length > 0));
        logWithheld(plan, (line) => live.log(appHid, line));

        await runStep(appHid, 'validation', async () => {
            refuseProblemsOf(plan);
            await validateCoActivations(plan);
            await validateAppConfigurations(plan.configurations, app.bundle, { package: installation.configurations, coDelivered: coDeliveredOf(plan.coActivations) });
        });
        const alsoActivated = await dependenciesStep(service, context, plan, app, 'activation', onOperation);
        await runStep(appHid, 'configuration', () => applyAppConfigurations(app, plan.configurations, (event) => {
            live.operation(appHid, event);
            onOperation?.(event);
        }, { package: installation.configurations }));

        live.finish(appHid, 'done');
        return {
            activated: plan.features.filter((feature) => feature.selected && feature.state !== 'installed').map((feature) => feature.hid),
            ...alsoActivated.length > 0 ? { alsoActivated } : {},
        };
    } finally {
        context.releaseAll();
    }
}
