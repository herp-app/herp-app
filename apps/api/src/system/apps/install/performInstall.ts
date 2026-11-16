import type App from '../model/App.js';
import type AppService from '../AppService.js';
import type { IApp } from '../model/App.js';
import type { IAppIcon, IAppReleaseImage, IAppSettingsSchema } from 'herp-types';
import { hidHex } from 'herp-types';
import AppError from '../AppError.js';
import AppInstallDocumentService from '../model/AppInstallDocument.js';
import UserService from '../../user/UserService.js';
import ContentService from '../../content/ContentService.js';
import MigrationService from '../../migrations/MigrationService.js';
import NodeTypeService from '../../workflows/engine/NodeTypeService.js';
import PermissionService from '../../permissions/PermissionService.js';
import * as Generator from 'generate-password';
import HerpId from '../../utils/idProvider/IdProvider.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import { persistApp } from '../model/appInstance.js';
import Axios from 'axios';
import { applyAppConfigurations } from '../configuration/applyAppConfigurations.js';
import { applyAppMigrations, selectMigrations, validateAppMigrations } from '../configuration/applyAppMigrations.js';
import { validateAppConfigurations } from '../configuration/validateAppConfigurations.js';
import { storeAppIcon, discardIconAsset, syncAppUserAvatar } from '../package/appIcon.js';
import { internalApiAddress, writeAppCredentials } from '../package/appCredentials.js';
import { appAlias } from '../container/runContainer.js';
import { appNetworkName } from '../container/containerNames.js';
import type { IAppDeployment, ISidecarBlock } from '../container/sidecars.js';
import { assertSidecarNamesFree, checkSidecarChoices, deployApp, ensureSidecarImages, pruneSidecarChoices, sidecarBlockOfInstallation } from '../container/sidecars.js';
import type { IAppInstallOptions } from '../AppService.js';
import { consoleWarn } from '../../utils/helper.js';
import { declaredSettingsSchema } from '../settings/settingsSchema.js';
import { sealApiKeySecret } from '../../secrets/apiKeySecrets.js';
import { assertPublicApiPrefixFree } from '../model/publicApiPrefix.js';
import { announceAppState } from '../model/appState.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';

/**
 * @file Installing an app: the one moment the operator's consent turns into everything the app is
 * given — its configuration, its migrations, its user, its permissions, and only then its process.
 * The record also takes the grant to act as the user, when the consented package asks for it.
 *
 * The order is the point and is not free to change. The configuration is applied and the
 * credentials are written *before* any of the app's own code runs, so a managed container comes up
 * to a system that is already prepared for it; an app whose install fails halfway has therefore
 * never executed. Every step reports into the shared install document, which is what the operator
 * watches while this runs.
 *
 * The record says installed before the app gets its credentials and before its container starts.
 * So an app can read its own settings at its first boot, and does not get a 401. This mark is
 * `installed`, `installedVersion`, the grant to act as the user, the public api prefix and the
 * settings schema. It is only in memory until the final record (see `AppService.holdInstallMark`):
 * a core that dies during the install boots with the record as it was, and the install can run
 * again. When the credentials or the container step fail, the mark is taken back: the record gets
 * the values it had before. A failed first install also removes the app container and revokes the
 * api key of this attempt, so no process keeps running with live credentials while the record says
 * not installed. A reconcile, whose record already said installed, keeps saying it and keeps its
 * access. Because the record says installed while the app boots, the first registration of the app
 * has to be signed with its own key, like every later one. The SDK does that with the key the
 * install wrote.
 *
 * The settings schema the package declares is checked with the delivery, so a block this core
 * cannot use refuses the install before anything is written.
 *
 * A finished install is announced with `app:state` as its very last step. A failed one is not,
 * because the record says not installed again. The exception is a failure while the final record
 * is written: the container runs then already, so open pages hear of it.
 *
 * The sidecars of the consented package start in the container step, with the network of the app
 * (see container/sidecars.ts). The operator may choose the optional ones at the install. The
 * consented block goes on the record, the choice and the sidecar containers on the instance. Their
 * images are pulled in the validation, before anything is written. A reconcile keeps the choice
 * this host made before, but only the part that still fits the block. An external app gets no
 * sidecars on its record, because the core runs nothing for it.
 *
 * A startAfterApp sidecar makes the container step wait for the registration of the app, and the
 * registration writes the endpoints into the record. So the final record is built from the record
 * as it is after the container step, not from the copy read at the start.
 */

export async function performInstall(service: AppService, id: string, reconcile?: boolean, options?: IAppInstallOptions) {
    const app = service.requireAppById(id);
    const { data: response, icon, manifest } = await service.readInstallation(app);

    if (!app.installationChecksum) {
        throw new AppError('noPreinstallCheck', 'The installation was not checked before. Please get install information first.');
    }

    // A reconcile converges a record that CLAIMS installed into an environment that is not —
    // the deployed yml said so, this host has none of it. Everything below is retry-idempotent
    // already; only this guard knows the difference.
    if (app.installed && !reconcile) {
        throw new AppError('alreadyInstalled', 'App already installed!');
    }

    // What this install is FOR. A fresh install targets what the package says it is; a
    // reconcile targets what the deployed record consented to — `version` is registration-
    // owned, and the surviving old container of a half-environment re-registers its own over
    // it, which must not be able to wedge the consent compare.
    const targetVersion = reconcile
        ? String(app.values.installedVersion ?? app.values.version ?? '')
        : String(app.values.version ?? '');

    // Check if installation configuration is still the same
    if (!service.matchesInstallationChecksum(response, targetVersion, String(app.installationChecksum ?? ''))) {
        throw new AppError('invalidChecksum', 'The installation configuration is not the same transmitted via getInstallInfo');
    }

    // From here on the installation writes: everything above only rejects, and a rejected
    // request is answered directly rather than being worth watching. The live document starts
    // where changes start.
    const appHid = app._hid.toString();
    const installRun = AppInstallDocumentService.getInstance();
    installRun.start(appHid, app.name);

    // Hold the delivery to the same standard as a configuration created through the designer,
    // and check that everything it points at exists — both before the first write, so an app
    // that would only configure half a bundle never gets to start.
    installRun.setStep(appHid, 'validation', 'running');
    let declaredSettings: IAppSettingsSchema | undefined;
    // The consented sidecars, and which optional ones run. Only for an app the core runs. A choice
    // in the request is checked strictly. A reconcile keeps the choice this host made before, but
    // only what still fits the block: a strict check of an old choice would fail on every boot.
    const sidecarBlock: ISidecarBlock = app.values.managed ? sidecarBlockOfInstallation(response) : {};
    let sidecarChoices: Record<string, boolean> | undefined;
    try {
        if (app.values.managed) {
            sidecarChoices = options?.sidecars !== undefined && options.sidecars !== null
                ? checkSidecarChoices(sidecarBlock, options.sidecars)
                : reconcile ? pruneSidecarChoices(sidecarBlock, app.values.sidecarsEnabled) : undefined;
            assertSidecarNamesFree(service.allApps, app, sidecarBlock);
        } else if (sidecarBlockOfInstallation(response).sidecars?.length) {
            installRun.log(appHid, 'The app asks for sidecars, but the core runs nothing for an app it does not manage. They are not started.');
        }
        declaredSettings = declaredSettingsSchema(manifest?.settings, app);
        await validateAppConfigurations(response.configurations);
        // Even though a fresh install selects no migrations: the files travel with the package,
        // and an author must learn about a broken one at their own first install — not when a
        // customer's update reaches its version.
        await validateAppMigrations(response.migrations, response.configurations);
        if (response.publicApi !== undefined) {
            assertPublicApiPrefixFree(service.allApps, appHid, response.publicApi.prefix);
        }
        // run() never pulls. The image of a required sidecar that cannot be pulled fails here, before
        // anything is written. An optional one is tried again by the deploy, which runs the app without it.
        await ensureSidecarImages(service, sidecarBlock, sidecarChoices);
        installRun.setStep(appHid, 'validation', 'done');
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        installRun.setStep(appHid, 'validation', 'failed', message);
        installRun.finish(appHid, 'failed', message);
        throw error;
    }

    installRun.setStep(appHid, 'user', 'running');

    const appUserEmail: string = app.name + '@herp.app';
    const appApiSecret: string = Generator.generate({ length: 12, strict: true, numbers: true, symbols: false });
    let appUserPassword = '';
    let userId: HerpId;
    let apiKeyHid = '';
    let apiKeySecret = '';
    let iconAssetHid: string | undefined;

    try {
        // Three answers, three roads. None: create the user. Exactly one: an uninstall kept it
        // (only its access was revoked) or a failed earlier attempt left it behind — keep it
        // under the same hid, refresh its role, issue a fresh api key; the password stays
        // unset, since what an app works with is the api key pair and only that is handed over.
        // Several: old duplicates need cleaning up, and quietly creating another would bury
        // that deeper.
        const existingUsers = await UserService.getInstance().countUsersWithEmail(appUserEmail);

        if (existingUsers > 1) {
            throw new AppError(
                'badData',
                `There are ${existingUsers} users with the address ${appUserEmail} — leftovers of earlier failed `
                + `installations. Remove all but one (or all) of them, then install again.`,
            );
        }

        if (existingUsers === 1) {
            const existingUser = await UserService.getInstance().getUserByEmail(appUserEmail);

            // Only a *app* user is the install's to adopt. The email is derived from the
            // manifest's name — attacker-chosen — and a staff account under that address must
            // never have its role rewritten or an api key minted in its name.
            const userTypes = existingUser.values.userType;
            if (!Array.isArray(userTypes) || !userTypes.includes('app')) {
                throw new AppError(
                    'badData',
                    `${appUserEmail} belongs to a regular user, not to an app. The app cannot `
                    + `install under this name.`,
                );
            }

            userId = existingUser._hid;
            await UserService.getInstance().setAppRolePermissions(appUserEmail, response.permissions ?? []);
            installRun.log(appHid, 'The app user already existed — kept, its role refreshed, a new api key issued.');

            // Best-effort like the update path: an icon is cosmetic and must not fail an
            // install. The leftover user's avatar doubles as the dedupe anchor — a failed
            // earlier run stored the asset but never reached the record write at the end.
            if (icon) {
                try {
                    let anchor = String(app.values.icon ?? '') || undefined;
                    const avatarHid = String(existingUser.values.avatar ?? '') || undefined;
                    if (!anchor && avatarHid) {
                        // The avatar is an ordinary admin-editable field that can point at any
                        // library asset — only one the app user itself created is the
                        // failed run's leftover, and only that is the app's to rewrite.
                        const candidate = await ContentService.getInstance().getByHerpId(new HerpId(avatarHid)).catch(() => undefined);
                        if (candidate && String(candidate.values.createdBy ?? '') === userId.toString()) {
                            anchor = avatarHid;
                        }
                    }
                    iconAssetHid = await storeAppIcon(icon, userId.toString(), anchor);
                    await syncAppUserAvatar(appUserEmail, iconAssetHid);
                } catch (error) {
                    consoleWarn(`Storing the icon of "${app.name}" failed — installing without it: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
        } else {
            appUserPassword = Generator.generate({ length: 32, strict: true, numbers: true, symbols: true });
            userId = new HerpId('Content__system__users');

            // The asset first, the user second: the avatar reference has to exist when the
            // user is built, and the asset's creator can reference the minted id already.
            // Best-effort — an icon is cosmetic and must not fail an install.
            if (icon) {
                try {
                    iconAssetHid = await storeAppIcon(icon, userId.toString(), String(app.values.icon ?? '') || undefined);
                } catch (error) {
                    consoleWarn(`Storing the icon of "${app.name}" failed — installing without it: ${error instanceof Error ? error.message : String(error)}`);
                }
            }

            try {
                await UserService.getInstance().createUser(
                    {
                        _hid: userId.toString(),
                        email: appUserEmail,
                        password: appUserPassword,
                        realName: app.name,
                        username: app.name,
                        language: 'en',
                        roles: [],
                        userType: ["app"],
                        // The app's face wherever users appear — the same asset the list
                        // and the manage page show.
                        ...(iconAssetHid ? { avatar: iconAssetHid } : {}),
                    },
                    {
                        creatorUserId: userId.toString(),
                        permissions: response.permissions ? response.permissions : [],
                    },
                );
            } catch (error) {
                // A FRESH asset dies with the user that never came to reference it — but a
                // reinstall may have deduped onto the hid the record still carries from before
                // the uninstall, and that one is not this attempt's to destroy.
                if (iconAssetHid && iconAssetHid !== String(app.values.icon ?? '')) {
                    await discardIconAsset(iconAssetHid).catch(() => undefined);
                }
                throw new AppError('badData', `User could not be created: \n ${error}`);
            }
        }

        // Create an API Key for the app
        const schema = ContentService.getInstance().getContentSchemaByName("Bundle.60225c7f7b6d3248e45a5f00", "userApiKeys");

        const contentToCreate = schema.build({
            label: `${app.name} API Access`,
            secret: appApiSecret,
            createdBy: userId,
            updatedBy: userId,
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        const apiKey = await ContentService.getInstance().create(contentToCreate);
        apiKeyHid = hidHex(apiKey._hid.toString());
        apiKeySecret = String(apiKey.values.secret);
        // The app receives the secret below; the core keeps it in the secret store when it can.
        await sealApiKeySecret(apiKey._hid.toString(), apiKeySecret);

        installRun.setStep(appHid, 'user', 'done');
    } catch (error) {
        // The same failure protocol as every other step: a run that dies here must not leave
        // the live document spinning on 'user' forever.
        const message = error instanceof Error ? error.message : String(error);
        installRun.setStep(appHid, 'user', 'failed', message);
        installRun.finish(appHid, 'failed', message);
        throw error;
    }

    try {
        // the app's bundle configuration: raw config objects the core turns into ensure
        // operations itself, grouped per bundle (an app may deliver into shared bundles too)
        installRun.setStep(appHid, 'configuration', 'running');
        await applyAppConfigurations(
            app.name,
            response.configurations,
            (event) => installRun.operation(appHid, event),
        );
        installRun.setStep(appHid, 'configuration', 'done');

        // apply the app's shipped ensure migrations (merge into the versioned config folder,
        // tracked and idempotent) — for the structural changes state cannot express
        installRun.setStep(appHid, 'migrations', 'running');
        // A fresh installation applies no migration: the shipped configuration already is the
        // target state, and replaying the history that produced it would at best be redundant.
        await applyAppMigrations(
            app.name,
            response.migrations,
            { to: targetVersion },
            (event) => installRun.operation(appHid, event),
        );
        installRun.setStep(appHid, 'migrations', 'done');
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        installRun.finish(appHid, 'failed', message);
        throw error;
    }

    // The record says installed before the app gets its credentials and before it runs, so the
    // app can read its own settings as soon as it boots. The mark is only in memory until the
    // final record: a core that dies before it boots with the record as it was. A later step that
    // fails takes it back.
    const wasInstalled = app.values.installed === true;
    try {
        service.holdInstallMark(service.requireAppById(id), {
            installed: true,
            installedVersion: targetVersion,
            // The grant to act as the user is the consented package's: `response` passed the
            // checksum, so the operator saw this ask in the review they approved.
            actAsUser: response.actAsUser === true ? true : null,
            // The public api, like the grant above, is the consented package's; its prefix is where it starts.
            publicApiPrefix: response.publicApi?.prefix ?? null,
            settingsSchema: declaredSettings ?? null,
        });
    } catch (error) {
        takeBackInstallMark(service, id);
        const message = error instanceof Error ? error.message : String(error);
        installRun.finish(appHid, 'failed', message);
        throw error;
    }

    // Hand the app its credentials. A managed one is not running yet — on purpose — so they
    // are written into the folder its container will mount and it reads them on first boot. Any
    // other app is asked to take them, and is allowed not to.
    installRun.setStep(appHid, 'credentials', 'running');
    const responseToService = {
        installed: true,
        user: appUserEmail,
        password: appUserPassword,
        apiKey: apiKeyHid,
        apiSecret: apiKeySecret,
    };
    try {
        if (app.values.managed) {
            // The address goes in with them: a managed container calls the api over the internal
            // network, never the public address, so that traffic can be denied a route out.
            // Written under the alias — the same folder _runContainer mounts.
            const api = internalApiAddress();
            await writeAppCredentials(appAlias(app), { ...responseToService, host: api.host, port: api.port });
            installRun.log(appHid, api.configured
                ? `The app will call the api at ${api.host}:${api.port}.`
                : `The app will call the api at ${api.host}:${api.port} — this api's own container name.`
                    + ` Set containerRuntime.apiAddress if that is not how it is reachable from the app network.`);
        } else {
            await Axios.post(`http://${app.host}:${app.port}/install`, responseToService);
        }
        installRun.setStep(appHid, 'credentials', 'done');
    } catch (error) {
        if (app.values.managed) {
            // Written by the core, so a failure here is the core's — and the container about to
            // start would come up with no way to authenticate.
            const message = error instanceof Error ? error.message : String(error);
            installRun.setStep(appHid, 'credentials', 'failed', message);
            takeBackInstallMark(service, id);
            if (!wasInstalled) {
                await undoFailedFirstInstall(service, app, appUserEmail, (line) => installRun.log(appHid, line));
            }
            installRun.finish(appHid, 'failed', message);
            throw error;
        }
        // An app without an /install endpoint is fine — it simply gets none.
        installRun.setStep(appHid, 'credentials', 'done');
        installRun.log(appHid, 'The app does not accept credentials — it has no /install endpoint.');
    }

    // The first time this app's code runs, and only now: its configuration is applied and
    // its credentials are in place.
    let deployment: IAppDeployment | undefined;
    if (app.values.managed) {
        installRun.setStep(appHid, 'container', 'running');
        try {
            deployment = await deployApp(service, app, {
                block: sidecarBlock,
                choices: sidecarChoices,
                log: (message) => installRun.log(appHid, message),
            });
            installRun.setStep(appHid, 'container', 'done');
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            installRun.setStep(appHid, 'container', 'failed', message);
            // Also when the app container ran and a required sidecar after it failed: the install
            // failed, so the record must not say installed.
            takeBackInstallMark(service, id);
            if (!wasInstalled) {
                await undoFailedFirstInstall(service, app, appUserEmail, (line) => installRun.log(appHid, line));
            }
            installRun.finish(appHid, 'failed', message);
            throw error;
        }
    }

    // The final record, and the first time the mark reaches the disk. The rest is what the
    // container step left: the container, the sidecars and the icon. A failed install took the
    // mark back above and can simply be retried.
    //
    // Still ahead of the node types on purpose: registerAppNodeTypes skips apps that
    // are not marked installed, so the flag has to be set before it, not after.
    //
    // Built from the *current* record, like the update does: the app may have registered while the
    // container step waited, and that registration wrote its version and endpoints.
    const current = service.requireAppById(id);
    const newApp = current.values;
    if (deployment) {
        newApp.containerId = deployment.containerId;
        newApp.containerStatus = 'running';
        newApp.sidecarContainers = deployment.sidecarContainers;
    }
    newApp.installed = true;
    // The configuration now matches what this container reports. From here the two only drift
    // apart again when a newer image registers, and that difference is the pending update.
    newApp.installedVersion = targetVersion;
    // The grant to act as the user is the consented package's: `response` passed the checksum,
    // so the operator saw this ask in the review they approved.
    newApp.actAsUser = response.actAsUser === true ? true : undefined;
    // The public api, like the grant above, is the consented package's; its prefix is where it starts.
    newApp.publicApiPrefix = response.publicApi?.prefix;
    // The sidecars are the consented package's too. The choice is this host's.
    newApp.sidecars = sidecarBlock.sidecars;
    newApp.volumes = sidecarBlock.volumes;
    newApp.sidecarsEnabled = sidecarChoices;
    newApp.settingsSchema = declaredSettings;
    if (iconAssetHid) {
        newApp.icon = iconAssetHid;
    } else if (!icon && String(newApp.icon ?? '')) {
        // A reinstall of a package that ships no icon: the one recorded before the uninstall
        // is not this version's face — same disposal as an update that drops its icon. Only a
        // completed disposal clears the reference; a failed one keeps it reachable for later.
        try {
            await syncAppUserAvatar(appUserEmail, undefined);
            await discardIconAsset(String(newApp.icon));
            newApp.icon = undefined;
        } catch (error) {
            consoleWarn(`Removing the recorded icon of "${app.name}" failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    // The hold ends here in any case. A hold that stayed would keep every later write of this
    // record on the values from before the install.
    let changedApp: App;
    try {
        changedApp = current.schema.build(newApp, current.values);
    } finally {
        service.releaseInstallMark(id, false);
    }

    // save in memory
    const appIndex = service.allApps.findIndex((appOfList) => appOfList._hid.toString() === id.toString());
    if (appIndex >= 0) {
        service.allApps[appIndex] = changedApp;
    }

    // save to configuration. This is the first write that carries the mark. A registration that is
    // still being written lands before it, because persistApp keeps the order of the writes.
    try {
        await persistApp(changedApp.values);
        await service.recordVersion(app.name, newApp.installedVersion);
    } catch (error) {
        announceAppState(appHid);
        throw error;
    }

    // Make the app's workflow node types available immediately —
    // registration is idempotent and refreshes already known app
    // node ids (host/port/schemas) with the current endpoint contract.
    installRun.setStep(appHid, 'nodeTypes', 'running');
    NodeTypeService.getInstance().registerAppNodeTypes();
    installRun.setStep(appHid, 'nodeTypes', 'done');

    installRun.finish(appHid, 'done');
    announceAppState(appHid);

    return responseToService;
}


/**
 * Give the record in memory the install mark it had before, after a step of the install failed.
 * The disk never had the mark, so nothing is written. The app may have registered in the meantime,
 * so the node types follow too. When that fails, the system log says so.
 */
function takeBackInstallMark(service: AppService, id: string): void {
    service.releaseInstallMark(id, true);
    try {
        NodeTypeService.getInstance().registerAppNodeTypes();
    } catch (error) {
        const app = service.getAppById(id);
        logInstallProblem(`The install of "${app?.name ?? id}" failed, and its workflow nodes could not be updated: `
            + `${error instanceof Error ? error.message : String(error)}. They are updated with the next registration of an app.`);
    }
}

/**
 * After a failed first install, the app must not keep running with live credentials while its
 * record says not installed. So its container and the network of its sidecars are removed, and
 * the access of its user is revoked, like an uninstall does it. The user itself stays, and the
 * next install takes it over. A reconcile does not come here: its record still says installed.
 */
async function undoFailedFirstInstall(service: AppService, app: App, appUserEmail: string, log: (line: string) => void): Promise<void> {
    if (app.values.managed) {
        const alias = appAlias(app);
        // Not there is fine: the container step may have failed before the app container ran.
        await service.containerRuntime.remove(alias).catch(() => undefined);
        // deployApp could not remove the network while the app container was still in it.
        await service.containerRuntime.removeNetwork(appNetworkName(alias)).catch(() => undefined);
        log('The app container of this attempt was removed.');
    }
    try {
        await UserService.getInstance().revokeAppUserAccess(appUserEmail);
        log('The api key of this attempt was revoked.');
    } catch (error) {
        logInstallProblem(`The install of "${app.name}" failed, and the api key of its app user could not be revoked: `
            + `${error instanceof Error ? error.message : String(error)}. Uninstall the app to revoke it.`);
    }
}

/** A problem of a failed install the operator has to know about, in the system log. */
function logInstallProblem(message: string): void {
    consoleWarn(message);
    try {
        SystemLogMessageService.getInstance().log({ message, variant: 'error', source: 'server', details: 'app install' });
    } catch {
        // The log is bookkeeping.
    }
}
