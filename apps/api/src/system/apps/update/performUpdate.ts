import type App from '../model/App.js';
import type AppService from '../AppService.js';
import type { IAppInstallation } from '../AppService.js';
import type { IAppIcon, IAppSettingsSchema, IAppSidecarContainer, IAppUpdateOptions } from 'herp-types';
import AppError from '../AppError.js';
import AppInstallDocumentService, { UPDATE_STEPS, stepsOfRun } from '../live/AppInstallDocument.js';
import { failRun, runStep } from '../live/runStep.js';
import { announceAppState } from '../live/appState.js';
import { appUserEmail } from '../model/appUser.js';
import NodeTypeService from '../../workflows/engine/NodeTypeService.js';
import UserService from '../../user/UserService.js';
import { applyAppConfigurations } from '../configuration/applyAppConfigurations.js';
import { applyAppMigrations, validateAppMigrations } from '../configuration/applyAppMigrations.js';
import { validateAppConfigurations } from '../configuration/validateAppConfigurations.js';
import { renamesOfRun, type IConfigurationRename } from '../configuration/migrationRenames.js';
import { planDelivery, refuseProblemsOf, warnOfStrictLines } from '../configuration/deliveryPlan.js';
import {
    coDeliveredOf, deliveryContextOf, dependenciesStep, logWithheld, releaseUnchosen, validateCoActivations, type IRunDeliveryContext,
} from '../configuration/coActivation.js';
import type { IDeliveryPlan } from '../configuration/deliveryContext.js';
import { iconAssetToReuse, storeAppIcon, removeRecordedIcon, syncAppUserAvatar } from '../package/appIcon.js';
import type { ISidecarBlock } from '../sidecars/sidecars.js';
import { assertSidecarNamesFree, ensureSidecarImages, pruneSidecarChoices, sidecarBlockOfInstallation } from '../sidecars/sidecars.js';
import { consoleWarn } from '../../utils/helper.js';
import { errorMessage } from '../../utils/errorMessage.js';
import { declaredSettingsSchema, putSettingsSchemaInForce } from '../settings/settingsSchema.js';
import { assertPublicApiPrefixFree } from '../ingress/publicApiPrefix.js';
import { proveCandidate, swapContainer } from './replaceContainer.js';
import { matchesInstallationChecksum } from '../package/consent.js';

/**
 * @file Updates an installed app to a reviewed version. `performUpdate` at the top of this file holds
 * the locks of the run, and `update` right below it is the whole flow, one line per step. The
 * functions below them are the steps, in the order they run.
 * The review that comes before is in `updateInfo.ts`, the two container steps are in
 * `replaceContainer.ts`.
 *
 * An update is riskier than an install, because something already runs and already has data. So
 * it goes in stages: the package is checked against the consent, the migrations between the two
 * versions and the configuration are applied, a candidate container proves that the new version
 * boots, and only then the old container goes. A failure before the swap leaves the running app
 * untouched.
 *
 * There is no way back on purpose. Migrations only run forwards, and the old container on a
 * migrated configuration can be worse than no container. The way back is the backup, and the
 * review says so.
 *
 * The record takes the new version only at the very end, together with what belongs to it: the
 * grant to act as the user, the public api, the sidecars, whether the package ships features and
 * the settings schema. A version that no longer asks for the grant loses it.
 *
 * A finished update is announced with `app:state`. So is a swap that failed, and a failure while
 * the record is written after the swap. A failure before the swap sends nothing.
 *
 * A reconcile runs the same flow for a deployed record, towards the version that record names
 * and under the consent that came with it.
 *
 * The features: the run is planned once, right after the package is checked against the consent
 * (deliveryPlan). The plan selects the units this update delivers: the core, the features installed
 * or already there, and the features of the operator's choice (`options.features`). A reconcile
 * takes no choice. The validation and the configuration see the selection. The migrations get the
 * features whose migrations may run, and those of them whose objects did not all arrive. The
 * validation knows the renames these migrations execute (migrationRenames), so a document the
 * package renames through its own migration passes. The checksum, the permissions, the sidecars and
 * the record take the whole package. The plan reads the instance and the other apps through the
 * delivery context of the run (coActivation.ts). A reconcile goes on with the lines of the strict
 * reference check and writes them as warnings. The live document names the features already there
 * that stay off because what they need cannot be met.
 *
 * The features of other apps: a feature of another installed app that a delivered unit needs is
 * switched on in that app by this run, before the migrations, in the step 'dependencies' that only
 * such a run shows. The run holds the lock of each such app from the plan on and lets go of every
 * lock it still holds when it ends, on every path. The validation step checks their parts first,
 * then the package with them. A reconcile never switches on a feature of another app.
 */

/** What changed on the icon of the app during an update. */
interface IIconChange {
    /** The asset the new icon was stored as. */
    iconHid?: string;
    /** True when the new version ships no icon and the old asset was removed. */
    clear: boolean;
}

/** What runs for the app after the container steps. */
interface IRunningContainers {
    containerId: string;
    sidecarContainers: Array<IAppSidecarContainer> | undefined;
}

/**
 * Updates the app with this id. With `reconcile` the boot reconcile calls it: `fromVersion` is
 * the version this host finished before, the lower bound of the migrations. `options` holds what
 * the operator chose in the update review.
 */
export async function performUpdate(service: AppService, id: string, reconcile?: { fromVersion?: string }, options?: IAppUpdateOptions) {
    const app = service.requireAppById(id);
    if (!app.values.installed) {
        throw new AppError('badData', 'The app is not installed — install it instead of updating it.');
    }
    // The locks of the other apps the run reads. A reconcile reads none, so it locks none.
    const context = deliveryContextOf(service, app, reconcile !== undefined ? 'review' : 'run');
    try {
        return await update(service, id, app, context, reconcile, options);
    } finally {
        context.releaseAll();
    }
}

/** The update itself, one line per step, under the locks of `context`. */
async function update(
    service: AppService,
    id: string,
    app: App,
    context: IRunDeliveryContext,
    reconcile: { fromVersion?: string } | undefined,
    options: IAppUpdateOptions | undefined,
) {
    const version = await targetVersionOf(service, app, id, reconcile !== undefined);

    const { data: installation, configurationPath, icon, manifest } = await service.readInstallation(app);
    assertConsented(service, app, installation, version, reconcile !== undefined);
    // What this run delivers. It only reads, and a problem it finds is refused in the validation step.
    const plan = await planDelivery(installation, app.bundle, reconcile !== undefined ? 'reconcileUpdate' : 'update', options?.features, context);
    releaseUnchosen(context, plan);

    // The settings the new version declares, checked before anything is written.
    const declaredSettings = declaredSettingsSchema(manifest?.settings, app);

    // A version may move the folder it keeps its configuration in. The record follows before the
    // container is replaced, because the container start reads it. It is written through the
    // service: the registration of the candidate replaces the record in the list, and a change on
    // this local copy would be lost.
    if (configurationPath && configurationPath !== String(app.values.configurationPath ?? '')) {
        await service.writeApp(app, { configurationPath });
    }

    const appHid = app._hid.toString();
    // The lower bound of the migrations: what was finished before this run. A reconcile cannot
    // read it from the record, because the deployed record already names the target.
    const installedVersion = reconcile ? reconcile.fromVersion : service.installedVersionOf(app);
    const updateRun = AppInstallDocumentService.getInstance();
    updateRun.start(appHid, app.name, stepsOfRun(UPDATE_STEPS, plan.coActivations.length > 0));
    logWithheld(plan, (line) => updateRun.log(appHid, line));

    const email = appUserEmail(String(app.name));
    // The sidecars of the new version, as the consent covers them. Only an app the core runs has any.
    const sidecarBlock: ISidecarBlock = app.values.managed ? sidecarBlockOfInstallation(installation) : {};

    // The validation and the migrations take the same range and the same features, so the
    // validation knows the renames the migrations will execute.
    const range = { from: installedVersion, to: version };
    const renames = renamesOfRun(installation.migrations, range, plan.runFeatures);
    await runStep(appHid, 'validation', () => validateUpdate(service, app, installation, plan, renames, sidecarBlock, email));
    await dependenciesStep(service, context, plan, app, 'update');

    // Migrations first, configuration second. This order is needed: a migration that renames,
    // removes, changes a field type or moves data must still find the old shape. The
    // configuration then ensures the final state. A document the package delivers under a new
    // name keeps its hid and is renamed by a renameEntity or renameField of this range; the
    // validation refuses any other rename.
    await runStep(appHid, 'migrations', () => applyAppMigrations(
        app.name,
        installation.migrations,
        range,
        (event) => updateRun.operation(appHid, event),
        { runFeatures: plan.runFeatures, incompleteFeatures: plan.incompleteFeatures },
    ));
    await runStep(appHid, 'configuration', () => applyAppConfigurations(
        app,
        plan.configurations,
        (event) => updateRun.operation(appHid, event),
        { package: installation.configurations },
    ));
    await runStep(appHid, 'permissions', async () => {
        const changed = await UserService.getInstance().setAppRolePermissions(email, installation.permissions ?? []);
        updateRun.log(appHid, changed ? 'App permissions updated.' : 'App permissions unchanged.');
    });

    const running = app.values.managed
        ? await replaceManagedContainer(service, app, id, version, sidecarBlock, declaredSettings)
        : await acceptExternalApp(service, app, id, declaredSettings);

    const iconChange = await updateIcon(app, email, icon);
    await writeUpdatedRecord(service, id, {
        installation, version, sidecarBlock, running, iconChange, reconcile: reconcile !== undefined, hasFeatures: plan.features.length > 0,
    });

    updateRun.setStep(appHid, 'nodeTypes', 'running');
    NodeTypeService.getInstance().registerAppNodeTypes();
    updateRun.setStep(appHid, 'nodeTypes', 'done');

    updateRun.finish(appHid, 'done');
    announceAppState(appHid);

    return { updated: true, version };
}

/**
 * The version this update goes to. A reviewed update goes to the pending version, and it must
 * have been reviewed. A reconcile goes to the version the deployed record names, and the record
 * must carry a consent.
 */
async function targetVersionOf(service: AppService, app: App, id: string, reconcile: boolean): Promise<string> {
    if (reconcile) {
        const target = String(app.values.installedVersion ?? app.values.version ?? '');
        if (!target) {
            throw new AppError('badData', 'The record names no version to reconcile to.');
        }
        if (!app.values.installationChecksum) {
            throw new AppError('noPreinstallCheck', 'The record carries no consent to reconcile under.');
        }
        return target;
    }
    if (!app.values.updateChecksum) {
        throw new AppError('noPreinstallCheck', 'The update was not reviewed. Please fetch the update information first.');
    }
    const pending = await service.getPendingUpdate(id);
    if (!pending) {
        throw new AppError('badData', 'There is no newer version of this app to install.');
    }
    return pending.version;
}

/**
 * Refuses a package that is not the one that was consented to. A reviewed update is compared with
 * the consent of the review (`updateChecksum`). A reconcile is compared with the consent that came
 * with the deployed record: nothing was reviewed on this host, the deploy is the review.
 */
function assertConsented(service: AppService, app: App, installation: IAppInstallation, version: string, reconcile: boolean): void {
    const consent = reconcile ? app.values.installationChecksum : app.values.updateChecksum;
    if (!matchesInstallationChecksum(installation, version, String(consent ?? ''))) {
        throw new AppError('invalidChecksum', reconcile
            ? 'The image does not hash to the consent the deployed record carries — review and update through the UI instead.'
            : 'The update changed since it was reviewed. Please review it again.');
    }
}

/**
 * The validation step: everything that has to be true before the first write. A plan with problems
 * is refused first. The parts of other apps the update switches on are validated, then the
 * documents the update delivers with the whole package they are a selection of and with those
 * parts, against this instance as the renames of the migrations step leave it, and the migrations
 * in the unit scope of the plan. A reconcile goes on with the lines of the strict reference check,
 * of the documents and of the migrations, and writes them as warnings once every check has passed.
 */
async function validateUpdate(
    service: AppService,
    app: App,
    installation: IAppInstallation,
    plan: IDeliveryPlan,
    renames: ReadonlyArray<IConfigurationRename>,
    sidecarBlock: ISidecarBlock,
    email: string,
): Promise<void> {
    const appHid = app._hid.toString();
    const log = (line: string): void => AppInstallDocumentService.getInstance().log(appHid, line);
    refuseProblemsOf(plan);
    // The lines of the strict check that do not refuse this run, written once every check passed.
    const strict = [...plan.strict];
    await validateCoActivations(plan);
    await validateAppConfigurations(plan.configurations, app.bundle, { package: installation.configurations, renames, coDelivered: coDeliveredOf(plan.coActivations) });
    // The target of a migration must exist today or come with this package. Else the migrations,
    // which run before the configuration, would fail halfway.
    await validateAppMigrations(installation.migrations, installation.configurations, plan.scope, (lines) => strict.push(...lines));

    // A prefix the app already holds stays. Only a new ask has to be free.
    if (installation.publicApi !== undefined && app.values.publicApiPrefix === undefined) {
        assertPublicApiPrefixFree(service.allApps, appHid, installation.publicApi.prefix);
    }

    // A new sidecar must not take the name of a container of another app. The image of a required
    // sidecar must be on this host before the first write, because starting a container never
    // pulls. An optional one that cannot be pulled does not fail the update.
    if (app.values.managed) {
        assertSidecarNamesFree(service.allApps, app, sidecarBlock);
        await ensureSidecarImages(service, sidecarBlock, app.values.sidecarsEnabled);
    }

    // The permissions step needs the user of the app, and it runs after the migrations and the
    // configuration. Without this check an app whose user is gone would fail an update that is
    // already half applied.
    if (!await UserService.getInstance().hasUserWithEmail(email)) {
        throw new AppError(
            'badData',
            `The app user ${email} does not exist. The app is recorded as installed, `
            + `but the user its permissions hang on is gone — it has to be reinstalled before it can be updated.`,
        );
    }
    warnOfStrictLines({ strict }, String(app.values.label ?? app.name), log);
}

/** The candidate and swap steps of an app the core runs (see `replaceContainer.ts`). */
async function replaceManagedContainer(
    service: AppService,
    app: App,
    id: string,
    version: string,
    sidecarBlock: ISidecarBlock,
    declaredSettings: IAppSettingsSchema | undefined,
): Promise<IRunningContainers> {
    await proveCandidate(service, id, version, sidecarBlock, app.values.sidecarsEnabled);
    const deployment = await swapContainer(service, id, sidecarBlock, declaredSettings);
    return { containerId: deployment.containerId, sidecarContainers: deployment.sidecarContainers };
}

/**
 * The candidate and swap steps of an external app. The core runs no container for it, so there is
 * nothing to replace: the update is pending because the new code already registered. Only the
 * settings schema of the new version goes in force.
 */
async function acceptExternalApp(
    service: AppService,
    app: App,
    id: string,
    declaredSettings: IAppSettingsSchema | undefined,
): Promise<IRunningContainers> {
    const appHid = app._hid.toString();
    const updateRun = AppInstallDocumentService.getInstance();
    updateRun.setStep(appHid, 'candidate', 'done');
    await putSettingsSchemaInForce(service, id, declaredSettings).catch((error: unknown) => failRun(appHid, error, 'swap'));
    updateRun.setStep(appHid, 'swap', 'done');
    updateRun.log(appHid, 'External app — no container to replace.');
    return { containerId: String(app.values.containerId ?? ''), sidecarContainers: app.values.sidecarContainers };
}

/**
 * The icon follows the version: a new one is stored over the old asset, and a version without an
 * icon removes the old one. An icon is only decoration, so a failure here never fails the update.
 * It is logged, and the record keeps what it has.
 *
 * The old asset is the one on the record. When that one is not on this instance (the record came
 * from another one), it is the asset behind the avatar of the app user (see `iconAssetToReuse`).
 */
async function updateIcon(app: App, email: string, icon: IAppIcon | undefined): Promise<IIconChange> {
    const recordedIconHid = String(app.values.icon ?? '') || undefined;
    if (!icon && !recordedIconHid) {
        return { clear: false };
    }
    try {
        const appUser = await UserService.getInstance().getUserByEmail(email);
        const appUserHid = appUser._hid.toString();
        const oldIconHid = await iconAssetToReuse(recordedIconHid, appUserHid, String(appUser.values.avatar ?? '') || undefined);
        if (icon) {
            const iconHid = await storeAppIcon(icon, appUserHid, oldIconHid);
            await syncAppUserAvatar(email, iconHid);
            return { iconHid, clear: false };
        }
        const toRemove = oldIconHid ?? recordedIconHid;
        if (toRemove) {
            // The reference is cleared only when the asset is really gone. An asset that is no
            // longer referenced but still there could never be reached again.
            await removeRecordedIcon(email, toRemove);
            return { clear: true };
        }
    } catch (e) {
        consoleWarn(icon
            ? `Updating the icon of "${app.name}" failed — keeping the recorded one: ${errorMessage(e)}`
            : `Removing the icon of "${app.name}" failed: ${errorMessage(e)}`);
    }
    return { clear: false };
}

/** What `writeUpdatedRecord` needs from the steps before it. */
interface IUpdatedRecordInput {
    installation: IAppInstallation;
    version: string;
    sidecarBlock: ISidecarBlock;
    running: IRunningContainers;
    iconChange: IIconChange;
    reconcile: boolean;
    /** Whether the package ships at least one feature: the plan lists every feature of the package. */
    hasFeatures: boolean;
}

/**
 * Writes the record of the new version. Only now the new version counts as installed: everything
 * that can fail has run.
 *
 * The record is built from the record as it is now, not from the copy read at the start: the
 * registration of the candidate wrote the new version and endpoints, and a stale copy would
 * overwrite them.
 */
async function writeUpdatedRecord(service: AppService, id: string, input: IUpdatedRecordInput): Promise<void> {
    const { installation, version, sidecarBlock, running, iconChange } = input;
    const current = service.requireAppById(id);
    const appHid = current._hid.toString();
    const record = current.values;
    record.version = version;
    record.installedVersion = version;
    // The grant to act as the user follows the consented package: a version that no longer asks
    // for it loses it.
    record.actAsUser = installation.actAsUser === true ? true : undefined;
    // The public api follows the package too. But while the new version still asks for one, the
    // prefix the administrator chose stays.
    record.publicApiPrefix = installation.publicApi !== undefined ? (record.publicApiPrefix ?? installation.publicApi.prefix) : undefined;
    if (!input.reconcile) {
        // The consent for the update becomes the consent of the installation. A reconcile ran
        // under the consent of the installation itself, so there is nothing to move.
        record.installationChecksum = String(record.updateChecksum ?? '');
        record.updateChecksum = undefined;
    }
    record.containerId = running.containerId;
    // The sidecars the operator agreed to with this version, and the ones that run now.
    record.sidecars = sidecarBlock.sidecars;
    record.volumes = sidecarBlock.volumes;
    // Whether the new version offers features, chosen or not. A version without any leaves the key out.
    record.hasFeatures = input.hasFeatures ? true : undefined;
    record.sidecarContainers = running.sidecarContainers;
    // A choice for a sidecar the new version no longer has, or now requires, is dropped. It would
    // fail the strict check of a later reinstall.
    record.sidecarsEnabled = pruneSidecarChoices(sidecarBlock, record.sidecarsEnabled);
    if (iconChange.iconHid) {
        record.icon = iconChange.iconHid;
    } else if (iconChange.clear) {
        record.icon = undefined;
    }

    const updated = current.schema.build(record, current.values);
    try {
        await service.replaceApp(updated);
        service.forgetPendingUpdates();
        await service.recordVersion(current.values.name, version);
    } catch (error) {
        // The new container runs already, so open pages must be told.
        announceAppState(appHid);
        throw error;
    }
}
