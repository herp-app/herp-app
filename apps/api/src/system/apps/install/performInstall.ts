import type App from '../model/App.js';
import type AppService from '../AppService.js';
import type { IAppInstallOptions } from '../AppService.js';
import type { IAppInstallation } from '../package/consent.js';
import type { IAppIcon, IAppManifest, IAppSettingsSchema } from 'herp-types';
import AppError from '../AppError.js';
import AppInstallDocumentService, { INSTALL_STEPS, stepsOfRun } from '../live/AppInstallDocument.js';
import { failRun, runStep } from '../live/runStep.js';
import NodeTypeService from '../../workflows/engine/NodeTypeService.js';
import { appUserEmail } from '../model/appUser.js';
import Axios from 'axios';
import { applyAppConfigurations } from '../configuration/applyAppConfigurations.js';
import { applyAppMigrations, validateAppMigrations } from '../configuration/applyAppMigrations.js';
import { validateAppConfigurations } from '../configuration/validateAppConfigurations.js';
import { planDelivery, refuseProblemsOf, warnOfStrictLines } from '../configuration/deliveryPlan.js';
import {
    coDeliveredOf, deliveryContextOf, dependenciesStep, logWithheld, releaseUnchosen, validateCoActivations, type IRunDeliveryContext,
} from '../configuration/coActivation.js';
import type { IDeliveryPlan } from '../configuration/deliveryContext.js';
import type { IDeliverySelection } from '../../features/deliverySelection.js';
import { removeRecordedIcon } from '../package/appIcon.js';
import { internalApiAddress, writeAppCredentials } from '../container/appCredentials.js';
import { appAlias } from '../container/runContainer.js';
import type { IAppDeployment, ISidecarBlock } from '../sidecars/sidecars.js';
import { assertSidecarNamesFree, checkSidecarChoices, deployApp, ensureSidecarImages, pruneSidecarChoices, sidecarBlockOfInstallation } from '../sidecars/sidecars.js';
import { consoleWarn } from '../../utils/helper.js';
import { errorMessage } from '../../utils/errorMessage.js';
import { declaredSettingsSchema } from '../settings/settingsSchema.js';
import { assertPublicApiPrefixFree } from '../ingress/publicApiPrefix.js';
import { announceAppState } from '../live/appState.js';
import { issueApiKey, prepareAppUser, type IInstallApiKey, type IInstallAppUser } from './installAppUser.js';
import { grantUserRolePermissions, ownBundleNamesOf, userRolePermissionProblems } from './userRolePermissions.js';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import { takeBackInstallMark, undoFailedFirstInstall } from './installUndo.js';
import { matchesInstallationChecksum } from '../package/consent.js';

/**
 * @file Installs an app. `performInstall` at the top of this file holds the locks of the run, and
 * `install` right below it is the whole flow, one line per step. The functions below them are the
 * steps, in the order they run.
 *
 * The order of the steps must not change. The configuration is applied and the credentials are
 * written before any code of the app runs. So the container of a managed app starts into a system
 * that is ready for it, and an app whose install fails halfway has never run. Every step reports
 * to the live document of the run, which the operator watches. After the configuration a first
 * install gives the default user role the permissions the app asks for it (userRolePermissions).
 *
 * The record says installed before the app gets its credentials and before its container starts
 * (the install mark, see `markInstalled`). So the app can read its own settings at its first boot.
 * Because of that, the first registration of the app must already be signed with its own key.
 *
 * A reconcile runs the same flow for a record that already says installed, on a host that has
 * nothing of the app yet (a deployed configuration). It keeps the access and the sidecar choice
 * the host had.
 *
 * The features: the run is planned once, right after the checks (deliveryPlan). The plan selects
 * the units of the package this run delivers: the core, the features installed or already there,
 * and the features of the operator's choice (`options.features`), else the ones on by default. A
 * reconcile takes no choice and no default. Only the validation, the configuration and the
 * migrations see the selection. The checksum, the user, the permissions, the sidecars and the
 * record take the whole package: the record says whether the package ships features at all
 * (`hasFeatures`). The plan reads the instance and the other apps through the delivery context of
 * the run (coActivation.ts). A reconcile goes on with the lines of the strict reference check and
 * writes them as warnings. The live document names the features on by default or already there that
 * stay off because what they need cannot be met.
 *
 * The features of other apps: a feature of another installed app that a delivered unit needs is
 * switched on in that app by this run. The run holds the lock of each such app from the plan on and
 * lets go of every lock it still holds when it ends, on every path. The validation step checks the
 * parts of those apps first, then the package with them. The step 'dependencies' applies them,
 * before the user step, and only a run that switches on something of another app shows it. A
 * reconcile never switches on a feature of another app.
 *
 * A finished install is announced with `app:state` as its last step. A failed one is not, because
 * the record says not installed again. The one exception is a failure while the final record is
 * written: the container runs then already, so open pages are told.
 */

/** What the validation step works out for the later steps. */
interface IValidatedDelivery {
    /** The settings schema the package declares, checked against this core. */
    declaredSettings: IAppSettingsSchema | undefined;
    /** The consented sidecars and volumes. Empty for an app the core does not run. */
    sidecarBlock: ISidecarBlock;
    /** Which optional sidecars run on this installation. */
    sidecarChoices: Record<string, boolean> | undefined;
}

/** The credentials the app gets. An external app receives exactly this object as the answer. */
interface IAppCredentials {
    installed: true;
    user: string;
    password: string;
    apiKey: string;
    apiSecret: string;
}

/**
 * Installs the app with this id. `reconcile` is true when the boot reconcile calls it for a
 * record that already says installed (see the top of this file). `options` holds what the
 * operator chose in the install wizard.
 */
export async function performInstall(service: AppService, id: string, reconcile?: boolean, options?: IAppInstallOptions) {
    const app = service.requireAppById(id);
    // The locks of the other apps the run reads. A reconcile reads none, so it locks none.
    const context = deliveryContextOf(service, app, reconcile === true ? 'review' : 'run');
    try {
        return await install(service, id, app, context, reconcile === true, options);
    } finally {
        context.releaseAll();
    }
}

/** The install itself, one line per step, under the locks of `context`. */
async function install(service: AppService, id: string, app: App, context: IRunDeliveryContext, reconcile: boolean, options: IAppInstallOptions | undefined) {
    const { data: installation, icon, manifest } = await service.readInstallation(app);
    const targetVersion = assertInstallAllowed(service, app, installation, reconcile);
    // What this run delivers. It only reads, and a problem it finds is refused in the validation step.
    const plan = await planDelivery(installation, app.bundle, reconcile ? 'reconcileInstall' : 'install', options?.features, context);
    releaseUnchosen(context, plan);

    // From here on the install writes. Everything above only refuses, and a refused request is
    // answered directly. So the live document starts here.
    const appHid = app._hid.toString();
    const installRun = AppInstallDocumentService.getInstance();
    installRun.start(appHid, app.name, stepsOfRun(INSTALL_STEPS, plan.coActivations.length > 0));
    logWithheld(plan, (line) => installRun.log(appHid, line));
    const email = appUserEmail(app.name);

    const delivery = await runStep(appHid, 'validation', () =>
        validateDelivery(service, app, installation, plan, manifest, reconcile, options));

    await dependenciesStep(service, context, plan, app, 'install');

    const appUser = await runStep(appHid, 'user', async () => {
        const user = await prepareAppUser(app, email, installation, icon, (message) => installRun.log(appHid, message));
        return { ...user, ...await issueApiKey(app, user.userId) };
    });

    await applyDelivery(app, installation, plan, targetVersion);

    // What every user gets on the content of the app. Only a first install grants: the record of
    // a reconcile already says installed, and from then on the default user role is the operator's.
    if (!reconcile) {
        await grantUserRolePermissions(installation.userRolePermissions, options, (line) => installRun.log(appHid, line));
    }

    const wasInstalled = app.values.installed === true;
    markInstalled(service, id, appHid, installation, targetVersion, delivery.declaredSettings);

    /** What a failed credentials or container step undoes before the run ends. */
    const undo = async (): Promise<void> => {
        takeBackInstallMark(service, id);
        if (!wasInstalled) {
            await undoFailedFirstInstall(service, app, email, (line) => installRun.log(appHid, line));
        }
    };

    const credentials = credentialsOf(email, appUser);
    await handOverCredentials(app, credentials, undo);

    // The first time code of this app runs: its configuration is applied and its credentials are
    // in place. An undo is needed also when the app container ran and a required sidecar after it
    // failed, because the install failed and the record must not say installed.
    const deployment = app.values.managed
        ? await runStep(appHid, 'container', () => deployApp(service, app, {
            block: delivery.sidecarBlock,
            choices: delivery.sidecarChoices,
            log: (message) => installRun.log(appHid, message),
        }), undo)
        : undefined;

    await writeInstalledRecord(service, id, {
        installation, targetVersion, delivery, deployment, email,
        iconAssetHid: appUser.iconAssetHid,
        packageHasIcon: Boolean(icon),
        hasFeatures: plan.features.length > 0,
    });

    // The node types of the app are available right away. The registration skips apps that are
    // not installed, so it has to come after the record above.
    installRun.setStep(appHid, 'nodeTypes', 'running');
    NodeTypeService.getInstance().registerAppNodeTypes();
    installRun.setStep(appHid, 'nodeTypes', 'done');

    installRun.finish(appHid, 'done');
    announceAppState(appHid);

    return credentials;
}

/**
 * Refuses an install that was not reviewed, an app that is installed already, and a package that
 * is not the one the operator reviewed.
 *
 * @returns the version this install is for. A fresh install takes the version the app registered
 * with. A reconcile takes the version the deployed record consented to: the old container of a
 * half-set-up host may register again and overwrite `version`, and that must not break the
 * comparison with the consent.
 */
function assertInstallAllowed(service: AppService, app: App, installation: IAppInstallation, reconcile: boolean): string {
    if (!app.installationChecksum) {
        throw new AppError('noPreinstallCheck', 'The installation was not checked before. Please get install information first.');
    }
    // A reconcile is for a record that already says installed. Every step below can run twice,
    // so only this check has to know the difference.
    if (app.installed && !reconcile) {
        throw new AppError('alreadyInstalled', 'App already installed!');
    }
    const targetVersion = reconcile
        ? String(app.values.installedVersion ?? app.values.version ?? '')
        : String(app.values.version ?? '');
    if (!matchesInstallationChecksum(installation, targetVersion, String(app.installationChecksum ?? ''))) {
        throw new AppError('invalidChecksum', 'The installation configuration is not the same transmitted via getInstallInfo');
    }
    return targetVersion;
}

/**
 * The validation step: checks everything the package delivers before the first write, so an app
 * that could only be set up halfway never starts. The delivered configuration is held to the same
 * rules as one made in the designer. A plan with problems is refused first. Then the parts of other
 * apps the run switches on are validated, and the documents the run delivers with the whole package
 * they are a selection of and with those parts. The migrations are checked in the unit scope of the
 * plan. A reconcile goes on with the lines of the strict reference check, of the documents and of
 * the migrations, and writes them as warnings once every check has passed.
 */
async function validateDelivery(
    service: AppService,
    app: App,
    installation: IAppInstallation,
    plan: IDeliveryPlan,
    manifest: IAppManifest | undefined,
    reconcile: boolean,
    options: IAppInstallOptions | undefined,
): Promise<IValidatedDelivery> {
    const appHid = app._hid.toString();
    // Only an app the core runs has sidecars.
    const sidecarBlock: ISidecarBlock = app.values.managed ? sidecarBlockOfInstallation(installation) : {};
    let sidecarChoices: Record<string, boolean> | undefined;
    if (app.values.managed) {
        sidecarChoices = sidecarChoicesOf(app, sidecarBlock, reconcile, options);
        assertSidecarNamesFree(service.allApps, app, sidecarBlock);
    } else if (sidecarBlockOfInstallation(installation).sidecars?.length) {
        AppInstallDocumentService.getInstance().log(appHid, 'The app asks for sidecars, but the core runs nothing for an app it does not manage. They are not started.');
    }

    const declaredSettings = declaredSettingsSchema(manifest?.settings, app);
    const log = (line: string): void => AppInstallDocumentService.getInstance().log(appHid, line);
    refuseProblemsOf(plan);
    // The lines of the strict check that do not refuse this run, written once every check passed.
    const strict = [...plan.strict];
    await validateCoActivations(plan);
    await validateAppConfigurations(plan.configurations, app.bundle, { package: installation.configurations, coDelivered: coDeliveredOf(plan.coActivations) });
    // An app may open only its own content to the users (install/userRolePermissions).
    if (installation.userRolePermissions?.length) {
        const knownBundles = await ConfigurationService.getInstance().getConfigurationsByType('bundle');
        const problems = userRolePermissionProblems(
            installation.userRolePermissions,
            ownBundleNamesOf(app.bundle, installation.configurations ?? [], knownBundles),
        );
        if (problems.length) {
            throw new AppError('badData', `The app asks for permissions it may not give the users:\n- ${problems.join('\n- ')}`);
        }
    }
    // A fresh install runs no migration, but the files are checked anyway. So an app author
    // learns about a broken migration at the first install, not at the update of a customer.
    await validateAppMigrations(installation.migrations, installation.configurations, plan.scope, (lines) => strict.push(...lines));
    if (installation.publicApi !== undefined) {
        assertPublicApiPrefixFree(service.allApps, appHid, installation.publicApi.prefix);
    }
    // Starting a container never pulls. The image of a required sidecar that cannot be pulled
    // fails here, before anything is written. An optional one is tried again by the deploy.
    await ensureSidecarImages(service, sidecarBlock, sidecarChoices);
    warnOfStrictLines({ strict }, String(app.values.label ?? app.name), log);

    return { declaredSettings, sidecarBlock, sidecarChoices };
}

/**
 * Which optional sidecars run. A choice from the install wizard is checked strictly. A reconcile
 * keeps the choice this host made before, but only the part that still fits the block: a strict
 * check of an old choice would fail on every boot. Without both, each sidecar follows its default.
 */
function sidecarChoicesOf(
    app: App,
    sidecarBlock: ISidecarBlock,
    reconcile: boolean,
    options: IAppInstallOptions | undefined,
): Record<string, boolean> | undefined {
    if (options?.sidecars !== undefined && options.sidecars !== null) {
        return checkSidecarChoices(sidecarBlock, options.sidecars);
    }
    return reconcile ? pruneSidecarChoices(sidecarBlock, app.values.sidecarsEnabled) : undefined;
}

/**
 * The configuration and migrations steps: applies the configuration the plan selected, grouped by
 * bundle and role, and then the migrations of the package up to the target version. A fresh install
 * selects no migration, because the delivered configuration already is the target state.
 */
async function applyDelivery(app: App, installation: IAppInstallation, plan: IDeliverySelection, targetVersion: string): Promise<void> {
    const appHid = app._hid.toString();
    const installRun = AppInstallDocumentService.getInstance();
    try {
        installRun.setStep(appHid, 'configuration', 'running');
        await applyAppConfigurations(
            app,
            plan.configurations,
            (event) => installRun.operation(appHid, event),
            { package: installation.configurations },
        );
        installRun.setStep(appHid, 'configuration', 'done');

        installRun.setStep(appHid, 'migrations', 'running');
        await applyAppMigrations(
            app.name,
            installation.migrations,
            { to: targetVersion },
            (event) => installRun.operation(appHid, event),
            { runFeatures: plan.runFeatures },
        );
        installRun.setStep(appHid, 'migrations', 'done');
    } catch (error) {
        failRun(appHid, error);
    }
}

/**
 * Puts the install mark on the record: installed, the version, the grant to act as the user, the
 * public api prefix and the settings schema. The grant and the prefix come from the package the
 * operator reviewed, because `installation` passed the comparison with the consent.
 *
 * The mark is only in memory until the final record (see `AppRegistry.ts`). A core
 * that dies during the install boots with the record as it was, and the install can run again. A
 * later step that fails takes the mark back.
 */
function markInstalled(
    service: AppService,
    id: string,
    appHid: string,
    installation: IAppInstallation,
    targetVersion: string,
    declaredSettings: IAppSettingsSchema | undefined,
): void {
    try {
        service.holdInstallMark(service.requireAppById(id), {
            installed: true,
            installedVersion: targetVersion,
            actAsUser: installation.actAsUser === true ? true : null,
            publicApiPrefix: installation.publicApi?.prefix ?? null,
            settingsSchema: declaredSettings ?? null,
        });
    } catch (error) {
        takeBackInstallMark(service, id);
        failRun(appHid, error);
    }
}

/** The credentials object from the address of the app user and what the user step made. */
function credentialsOf(email: string, appUser: IInstallAppUser & IInstallApiKey): IAppCredentials {
    return {
        installed: true,
        user: email,
        password: appUser.password,
        apiKey: appUser.apiKeyHid,
        apiSecret: appUser.apiKeySecret,
    };
}

/**
 * The credentials step. A managed app does not run yet, so its credentials are written into the
 * folder its container will mount, and it reads them at its first boot. An external app is asked
 * to take them over http, and it may refuse. `undo` runs when the write for a managed app fails:
 * its container would start without a way to log in.
 */
async function handOverCredentials(app: App, credentials: IAppCredentials, undo: () => Promise<void>): Promise<void> {
    const appHid = app._hid.toString();
    const installRun = AppInstallDocumentService.getInstance();

    if (!app.values.managed) {
        installRun.setStep(appHid, 'credentials', 'running');
        const accepted = await Axios.post(`http://${app.host}:${app.port}/install`, credentials).then(() => true, () => false);
        installRun.setStep(appHid, 'credentials', 'done');
        if (!accepted) {
            // An app without an /install endpoint is fine. It gets no credentials.
            installRun.log(appHid, 'The app does not accept credentials — it has no /install endpoint.');
        }
        return;
    }

    await runStep(appHid, 'credentials', async () => {
        // The address of the api goes in too: a managed container calls the api over the internal
        // network, never over the public address. The file is written under the alias, into the
        // folder the container mounts.
        const api = internalApiAddress();
        await writeAppCredentials(appAlias(app), { ...credentials, host: api.host, port: api.port });
        installRun.log(appHid, api.configured
            ? `The app will call the api at ${api.host}:${api.port}.`
            : `The app will call the api at ${api.host}:${api.port} — this api's own container name.`
                + ` Set containerRuntime.apiAddress if that is not how it is reachable from the app network.`);
    }, undo);
}

/** What `writeInstalledRecord` needs from the steps before it. */
interface IInstalledRecordInput {
    installation: IAppInstallation;
    targetVersion: string;
    delivery: IValidatedDelivery;
    /** What the container step started. Undefined for an external app. */
    deployment: IAppDeployment | undefined;
    email: string;
    /** The asset the icon of the package was stored as, when storing worked. */
    iconAssetHid: string | undefined;
    /** Whether the package ships an icon at all. */
    packageHasIcon: boolean;
    /** Whether the package ships at least one feature: the plan lists every feature of the package. */
    hasFeatures: boolean;
}

/**
 * Writes the final record. This is the first write that carries the install mark to the disk.
 *
 * The record is built from the record as it is now, not from the copy read at the start: the app
 * may have registered while the container step waited, and that registration wrote its version
 * and endpoints.
 */
async function writeInstalledRecord(service: AppService, id: string, input: IInstalledRecordInput): Promise<void> {
    const { installation, targetVersion, delivery, deployment } = input;
    const current = service.requireAppById(id);
    const appHid = current._hid.toString();
    const record = current.values;
    if (deployment) {
        record.containerId = deployment.containerId;
        record.containerStatus = 'running';
        record.sidecarContainers = deployment.sidecarContainers;
    }
    record.installed = true;
    // The installed version now is the version the container reports. They differ again only
    // when a newer image registers, and that difference is the pending update.
    record.installedVersion = targetVersion;
    // The grant, the public api and the sidecars come from the package the operator reviewed.
    // The choice of optional sidecars is the choice of this host.
    record.actAsUser = installation.actAsUser === true ? true : undefined;
    record.publicApiPrefix = installation.publicApi?.prefix;
    record.sidecars = delivery.sidecarBlock.sidecars;
    record.volumes = delivery.sidecarBlock.volumes;
    // Whether the package offers features, chosen or not. A package without any leaves the key out.
    record.hasFeatures = input.hasFeatures ? true : undefined;
    record.sidecarsEnabled = delivery.sidecarChoices;
    record.settingsSchema = delivery.declaredSettings;
    if (input.iconAssetHid) {
        record.icon = input.iconAssetHid;
    } else if (!input.packageHasIcon && String(record.icon ?? '')) {
        // A reinstall of a package without an icon: the icon from before the uninstall does not
        // belong to this version. The reference is cleared only when the asset is really gone.
        try {
            await removeRecordedIcon(input.email, String(record.icon));
            record.icon = undefined;
        } catch (error) {
            consoleWarn(`Removing the recorded icon of "${current.name}" failed: ${errorMessage(error)}`);
        }
    }

    // The hold of the install mark ends here in any case. A hold that stayed would keep every
    // later write of this record on the values from before the install.
    let installed: App;
    try {
        installed = current.schema.build(record, current.values);
    } finally {
        service.releaseInstallMark(id, false);
    }

    // A registration that is still being written lands before this write, because the writes of
    // one record keep their order.
    try {
        await service.replaceApp(installed);
        await service.recordVersion(current.name, record.installedVersion);
    } catch (error) {
        // The container runs already, so open pages must be told.
        announceAppState(appHid);
        throw error;
    }
}
