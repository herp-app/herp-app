import type AppService from '../AppService.js';
import AppError from '../AppError.js';
import AppInstallDocumentService, { UNINSTALL_STEPS } from '../live/AppInstallDocument.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import { persistApp } from '../model/appInstance.js';
import ContentService from '../../content/ContentService.js';
import UserService from '../../user/UserService.js';
import NodeTypeService from '../../workflows/engine/NodeTypeService.js';
import { discardIconAsset, syncAppUserAvatar } from '../package/appIcon.js';
import { removeAppCredentials } from '../container/appCredentials.js';
import { appAlias } from '../container/runContainer.js';
import { removeSidecars } from '../sidecars/sidecars.js';
import { consoleWarn } from '../../utils/helper.js';
import AppSettingsService from '../settings/AppSettingsService.js';
import { announceAppState } from '../live/appState.js';
import { appUserEmail } from '../model/appUser.js';
import { appCandidateContainerName, appContainerName } from '../container/containerNames.js';
import { removeOwnContainerByName } from '../container/ownContainers.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file The installation backwards, and the record's own removal.
 *
 * Uninstalling takes away the access — container, credentials, api keys, password, the grant to
 * act as the user — and deliberately leaves everything that describes or holds data: the delivered
 * configuration carries the structure the user's records live in, the migration files describe what
 * happened to exactly those records, and the app user itself stays with its role, so a reinstall
 * adopts the same identity under the same hid instead of minting a new one. Every step treats
 * "already gone" as done, so a failed uninstall is retried by running it again.
 *
 * Removing is the separate second decision that the app is not wanted at all — and only ever for a
 * record that carries no installation. Its settings document goes with the record.
 *
 * A finished uninstall is announced with `app:state`. So is one that failed after the container
 * step, because the container is gone then and open pages would keep a stale state.
 *
 * The sidecars and the network of the app go with the container. The named volumes stay: they hold
 * data, and a reinstall finds it again. The consented sidecars, whether the package ships features
 * and the choice of this host are forgotten with the consent.
 */

export async function performUninstall(service: AppService, id: string): Promise<{ uninstalled: boolean }> {
    const app = service.requireAppById(id);
    if (!app.values.installed) {
        throw new AppError('badData', 'The app is not installed — a record without an installation is removed, not uninstalled.');
    }

    const appHid = app._hid.toString();
    const run = AppInstallDocumentService.getInstance();
    run.start(appHid, app.name, UNINSTALL_STEPS);

    // Set once the container step ran: from then on a failure changed the app too.
    let containerGone = false;
    const fail = (step: string, error: unknown): never => {
        const message = errorMessage(error);
        run.setStep(appHid, step, 'failed', message);
        run.finish(appHid, 'failed', message);
        if (containerGone) {
            announceAppState(appHid);
        }
        throw error;
    };

    run.setStep(appHid, 'container', 'running');
    try {
        if (app.values.managed) {
            const alias = appAlias(app);
            if (app.values.containerId) {
                await service.containerRuntime.remove(String(app.values.containerId)).catch(() => undefined);
            }
            // By name too, and the candidate leftover with it — whatever holds the name goes. With
            // a namespace only a container of this herp instance goes.
            await removeOwnContainerByName(service.containerRuntime, appContainerName(alias)).catch(() => undefined);
            await removeOwnContainerByName(service.containerRuntime, appCandidateContainerName(alias)).catch(() => undefined);
            // After the app container: the network can only go once nothing is in it.
            await removeSidecars(service, app, (message) => run.log(appHid, message));
            run.log(appHid, 'The image stays on the docker host — remove it there if nothing else uses it.');
        } else {
            run.log(appHid, 'External app — its process is not the core\'s to stop; its credentials are revoked below.');
        }
        run.setStep(appHid, 'container', 'done');
        containerGone = true;
    } catch (error) {
        fail('container', error);
    }

    run.setStep(appHid, 'credentials', 'running');
    try {
        if (app.values.managed) {
            await removeAppCredentials(appAlias(app));
            run.log(appHid, 'The configuration folder itself stays — it is the operator\'s, and may hold the app\'s own files.');
        }
        run.setStep(appHid, 'credentials', 'done');
    } catch (error) {
        fail('credentials', error);
    }

    run.setStep(appHid, 'access', 'running');
    try {
        const revoked = await UserService.getInstance().revokeAppUserAccess(appUserEmail(String(app.name)));
        run.log(appHid, revoked > 0
            ? `Revoked the access of ${revoked} app user(s): every api key they issued is gone and the `
                + 'password is scrambled — user and role stay, so a reinstall keeps the same identity.'
            : 'No app user found — nothing to revoke.');
        run.setStep(appHid, 'access', 'done');
    } catch (error) {
        fail('access', error);
    }

    run.setStep(appHid, 'record', 'running');
    try {
        // Only now is the app uninstalled: everything that can fail has run. Read fresh —
        // a registration may have replaced the instance while the steps above were running.
        const current = service.requireAppById(id);
        const updated = current.values;
        updated.installed = false;
        updated.installedVersion = undefined;
        updated.installationChecksum = undefined;
        updated.updateChecksum = undefined;
        updated.containerId = undefined;
        updated.containerStatus = undefined;
        // The grant to act as the user is part of the access: a reinstall asks for it again.
        updated.actAsUser = undefined;
        // So is the public api: a reinstall asks for it again.
        updated.publicApiPrefix = undefined;
        // The sidecars were part of the consent, and their containers are gone. Whether the
        // package ships features goes with the consent too.
        updated.sidecars = undefined;
        updated.volumes = undefined;
        updated.hasFeatures = undefined;
        updated.sidecarsEnabled = undefined;
        updated.sidecarContainers = undefined;

        const changed = current.schema.build(updated, current.values);

        // Disk before memory: the guard at the top refuses uninstalled apps, so flipping
        // the list first would make a failed write unretryable — memory saying uninstalled,
        // the yml still saying installed, and a restart resurrecting the half-state.
        await persistApp(changed.values);
        const index = service.allApps.findIndex((entry) => entry._hid.toString() === appHid);
        if (index >= 0) {
            service.allApps[index] = changed;
        }
        service.forgetPendingUpdates();
        run.setStep(appHid, 'record', 'done');
    } catch (error) {
        fail('record', error);
    }

    run.setStep(appHid, 'nodeTypes', 'running');
    NodeTypeService.getInstance().registerAppNodeTypes();
    run.setStep(appHid, 'nodeTypes', 'done');

    run.finish(appHid, 'done');
    announceAppState(appHid);
    return { uninstalled: true };
}


/**
 * Take an app out of the list — only ever a record without an installation.
 *
 * The complement of {@link uninstallApp}: uninstalling leaves the record so a reinstall is
 * cheap, and removing is the explicit second decision that it is not wanted at all. The config
 * record is soft-deleted the way every configuration is.
 */
export async function removeApp(service: AppService, id: string): Promise<void> {
    const app = service.requireAppById(id);
    if (app.values.installed) {
        throw new AppError('badData', 'An installed app cannot be removed — uninstall it first.');
    }

    const index = service.allApps.findIndex((entry) => entry._hid.toString() === app._hid.toString());
    if (index >= 0) {
        await persistApp({ ...service.allApps[index].values, deleted: true });
        service.allApps.splice(index, 1);
    }

    // The admin's values for it go the same way as the record: soft-deleted, so the history keeps
    // them. Best-effort like the icon below: the record is already gone, and a document left
    // behind only waits to be deleted.
    await AppSettingsService.getInstance().removeApp(app).catch((e) =>
        consoleWarn(`Removing the settings of "${app.name}" failed — its settings document stays: ${errorMessage(e)}`));

    // The icon asset was the install's creation; with the record gone nothing references
    // it, and asset records have no garbage collection that would pick it up.
    const iconHid = String(app.values.icon ?? '') || undefined;
    if (iconHid) {
        await discardIconAsset(iconHid).catch(() => undefined);
    }

    // The provisioning that created a managed record outlives it otherwise — reserving the
    // alias against a re-add and reporting a status for an app that no longer exists.
    service.forgetProvisioningFor(app._hid.toString());

}
