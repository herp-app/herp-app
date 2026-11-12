import type App from '../model/App.js';
import type { IApp } from '../model/App.js';
import type AppService from '../AppService.js';
import type { IAppReleaseImage } from 'herp-types';
import AppError from '../AppError.js';
import AppInstallDocumentService, { UPDATE_STEPS } from '../model/AppInstallDocument.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import { persistApp } from '../model/appInstance.js';
import NodeTypeService from '../../workflows/engine/NodeTypeService.js';
import UserService from '../../user/UserService.js';
import Semver from 'semver';
import AppSchema from '../model/AppSchema.js';
import { setConfiguration } from '../../configurations/ConfigurationUtils.js';
import { getContainerRuntimeConfig } from '../../../serverconfig/index.js';
import { applyAppConfigurations } from '../configuration/applyAppConfigurations.js';
import { applyAppMigrations, selectMigrations, validateAppMigrations } from '../configuration/applyAppMigrations.js';
import { validateAppConfigurations } from '../configuration/validateAppConfigurations.js';
import { appConfigurationChanges } from '../configuration/appConfigurationChanges.js';
import { selectReleases } from '../package/appReleases.js';
import { storeAppIcon, discardIconAsset, syncAppUserAvatar } from '../package/appIcon.js';
import { appAlias, runCandidate, runContainer } from '../container/runContainer.js';
import { releaseImagesFor } from '../package/releaseImages.js';
import { consoleWarn } from '../../utils/helper.js';
import { declaredSettingsSchema, putSettingsSchemaInForce } from '../settings/settingsSchema.js';
import { assertPublicApiPrefixFree } from '../model/publicApiPrefix.js';

/**
 * @file Applying a reviewed update: the candidate proves the new version comes up, then it takes
 * the app's place.
 *
 * An update differs from an install in the one thing that makes it risky — something is already
 * running and already has data. So it is deliberately staged: the package is read and checked
 * against the consent, the configuration and the migrations between the two versions are applied,
 * a candidate container proves the new version boots and reports itself, and only then does the
 * old container go. A failure before the swap leaves the running app untouched. The record then
 * takes the new version's grant to act as the user, so a version that drops the ask revokes it.
 *
 * The settings schema the new version declares goes in force right before its container takes
 * over, once the candidate has proven itself under the old one — or, for an app the core does not
 * run, with the swap step. It is never put back: a failed candidate never touched it.
 */

/**
 * What a pending update would apply, and arming the consent for it.
 *
 * Describes the new package, not the running app — describing what is already installed
 * would defeat the purpose. The checksum lands in `updateChecksum`, kept apart from the
 * installation's: that one records consent already given, and looking at an update and walking
 * away must not overwrite it.
 */
export async function getUpdateInfo(service: AppService, id: string) {
    const app = service.requireAppById(id);
    const pending = await service.getPendingUpdate(id);
    if (!pending) {
        throw new AppError('badData', 'There is no newer version of this app to install.');
    }

    const { data: result, releaseImages } = await service.readInstallation(app);

    const newApp = app.values;
    newApp.updateChecksum = service.installationChecksum(result, pending.version);

    await setConfiguration<IApp, AppSchema, App>(
        newApp,
        new AppSchema(),
        service.allApps,
        ms => ms.name === newApp.name && ms.bundle.toString() === newApp.bundle.toString(),
    );

    const changedApp = app.schema.build(newApp, app.values);
    await persistApp(changedApp.values);

    // The same lower bound the apply uses — _installedVersionOf, not the raw field. Reading the
    // raw field here made the review claim fresh-install semantics for a legacy app while
    // the apply ran every intermediate migration: the operator approved less than executed.
    const installedVersion = service.installedVersionOf(app) || undefined;
    const { releases, ...manifest } = result;
    const releaseNotes = selectReleases(releases, { from: installedVersion, to: pending.version });
    return {
        ...manifest,
        releaseNotes,
        releaseImages: releaseImagesFor(releaseNotes, releaseImages),
        // The migrations this step will actually run — the same selection the apply makes. A
        // app ships its whole history, and listing all of it made a one-migration update
        // read like a replay of everything since 1.0.
        migrations: selectMigrations(
            (result.migrations ?? []).filter((migration) => Boolean(Semver.valid(migration.version))),
            { from: installedVersion, to: pending.version },
        ),
        version: pending.version,
        installedVersion,
        // The point of an update review: most of what a package delivers is already installed,
        // and without this the operator cannot tell a two-object change from a rewrite.
        changes: await appConfigurationChanges(result.configurations ?? []),
    };
}


export async function performUpdate(service: AppService, id: string, reconcile?: { fromVersion?: string }) {
    const app = service.requireAppById(id);

    if (!app.values.installed) {
        throw new AppError('badData', 'The app is not installed — install it instead of updating it.');
    }

    // Two consents, one flow. A reviewed update runs under the freshly armed updateChecksum
    // towards the pending version. A reconcile runs under the consent that TRAVELLED with the
    // deployed record, towards the version that record prescribes — nothing was reviewed here,
    // the deploy is the review.
    let pending: { version: string };
    if (reconcile) {
        const target = String(app.values.installedVersion ?? app.values.version ?? '');
        if (!target) {
            throw new AppError('badData', 'The record names no version to reconcile to.');
        }
        if (!app.values.installationChecksum) {
            throw new AppError('noPreinstallCheck', 'The record carries no consent to reconcile under.');
        }
        pending = { version: target };
    } else {
        if (!app.values.updateChecksum) {
            throw new AppError('noPreinstallCheck', 'The update was not reviewed. Please fetch the update information first.');
        }
        const found = await service.getPendingUpdate(id);
        if (!found) {
            throw new AppError('badData', 'There is no newer version of this app to install.');
        }
        pending = found;
    }

    const { data: response, configurationPath, icon, manifest } = await service.readInstallation(app);
    const consent = reconcile ? app.values.installationChecksum : app.values.updateChecksum;
    if (!service.matchesInstallationChecksum(response, pending.version, String(consent ?? ''))) {
        throw new AppError('invalidChecksum', reconcile
            ? 'The image does not hash to the consent the deployed record carries — review and update through the UI instead.'
            : 'The update changed since it was reviewed. Please review it again.');
    }

    // The settings the new version declares, checked before anything is written.
    const declaredSettings = declaredSettingsSchema(manifest?.settings, app);

    // A version is allowed to move the folder it keeps its configuration in, so the record
    // follows it — before the container is replaced, which is what reads it. Persisted through
    // the list rather than onto this local instance: the candidate's registration replaces the
    // array entry, and a mutation on a detached instance would be silently lost.
    if (configurationPath && configurationPath !== String(app.values.configurationPath ?? '')) {
        await service.writeApp(app, { configurationPath });
    }

    const appHid = app._hid.toString();
    // The migration lower bound: what was completed BEFORE this run. A reconcile cannot read
    // it off the record — the deployed installedVersion already states the target — so it
    // brings the environment-local marker instead.
    const installedVersion = reconcile ? reconcile.fromVersion : service.installedVersionOf(app);
    const updateRun = AppInstallDocumentService.getInstance();
    updateRun.start(appHid, app.name, UPDATE_STEPS);

    const fail = (step: string, error: unknown): never => {
        const message = error instanceof Error ? error.message : String(error);
        updateRun.setStep(appHid, step, 'failed', message);
        updateRun.finish(appHid, 'failed', message);
        throw error;
    };

    const serviceUserEmail = `${String(app.name)}@herp.app`;

    updateRun.setStep(appHid, 'validation', 'running');
    try {
        await validateAppConfigurations(response.configurations);
        // With the delivery: migration targets must exist today or arrive in this very
        // package, or the migrations-before-configuration order would wedge at apply time.
        await validateAppMigrations(response.migrations, response.configurations);

        // A prefix the app already holds stays (see below); only a new ask has to be free.
        if (response.publicApi !== undefined && app.values.publicApiPrefix === undefined) {
            assertPublicApiPrefixFree(service.allApps, appHid, response.publicApi.prefix);
        }

        // Everything that has to be true before the first write belongs here. The app's own
        // user is one of those things: the permissions step cannot refresh a role that has no
        // user, and it runs after the configuration and the migrations — so an app whose user
        // was lost would otherwise fail an update it had already half applied.
        if (!await UserService.getInstance().hasUserWithEmail(serviceUserEmail)) {
            throw new AppError(
                'badData',
                `The app user ${serviceUserEmail} does not exist. The app is recorded as installed, `
                + `but the user its permissions hang on is gone — it has to be reinstalled before it can be updated.`,
            );
        }

        updateRun.setStep(appHid, 'validation', 'done');
    } catch (error) {
        fail('validation', error);
    }

    // Migrations first, configuration second — the order is the correctness. The migrations
    // are the history that brings the old installation forward: a rename still finds the old
    // shape it renames. The configuration then ensures the final state, which after the
    // migrations is mostly a no-op. The other way round, the ensured target state made every
    // rename fail over its own destination and silently lost the data move with it.
    updateRun.setStep(appHid, 'migrations', 'running');
    try {
        await applyAppMigrations(
            app.name,
            response.migrations,
            { from: installedVersion, to: pending.version },
            (event) => updateRun.operation(appHid, event),
        );
        updateRun.setStep(appHid, 'migrations', 'done');
    } catch (error) {
        fail('migrations', error);
    }

    updateRun.setStep(appHid, 'configuration', 'running');
    try {
        await applyAppConfigurations(
            app.name,
            response.configurations,
            (event) => updateRun.operation(appHid, event),
        );
        updateRun.setStep(appHid, 'configuration', 'done');
    } catch (error) {
        fail('configuration', error);
    }

    updateRun.setStep(appHid, 'permissions', 'running');
    try {
        const changed = await UserService.getInstance().setAppRolePermissions(
            serviceUserEmail,
            response.permissions ?? [],
        );
        updateRun.log(appHid, changed ? 'App permissions updated.' : 'App permissions unchanged.');
        updateRun.setStep(appHid, 'permissions', 'done');
    } catch (error) {
        fail('permissions', error);
    }

    // The first moment the new code runs at all — and it runs as a candidate: a second
    // container under a temporary name, next to the old one, which keeps serving. Nothing is
    // replaced until the candidate has come up and *reported itself* — a broken image that
    // starts but never registers fails the update here, with the old container untouched, the
    // version fields unwritten, and the update still pending and retryable. This is the gate
    // "no rollback" leans on: the only way forward must be proven before the way back is gone.
    let containerId = String(app.values.containerId ?? '');
    if (app.values.managed) {
        updateRun.setStep(appHid, 'candidate', 'running');
        let candidateId = '';
        try {
            const gateSince = Date.now();
            candidateId = await runCandidate(service, service.requireAppById(id));
            updateRun.log(appHid, `Candidate container started — waiting for version ${pending.version} to report itself.`);
            const reported = await awaitVersionReport(service, appHid, pending.version, gateSince);
            await service.containerRuntime.remove(candidateId).catch(() => undefined);
            if (!reported) {
                throw new AppError(
                    'badData',
                    `The new version started but never reported itself. The running app was left untouched `
                    + `and the update stays pending — check the new image's logs and apply the update again.`,
                );
            }
            updateRun.setStep(appHid, 'candidate', 'done');
        } catch (error) {
            if (candidateId) {
                await service.containerRuntime.remove(candidateId).catch(() => undefined);
            }
            fail('candidate', error);
        }

        updateRun.setStep(appHid, 'swap', 'running');
        // In force before the new container starts, which may read its settings as it boots. A
        // failed write leaves the old container serving.
        await putSettingsSchemaInForce(service, id, declaredSettings).catch((error: unknown) => fail('swap', error));
        try {
            // Re-resolved: the candidate's registration replaced the in-memory record, and the
            // instance this method started with no longer is the one in the list.
            containerId = await runContainer(service, service.requireAppById(id));
            updateRun.setStep(appHid, 'swap', 'done');
        } catch (error) {
            // The old container is already gone here. A dead id on the record would make every
            // later start/stop/state call fail over a container that does not exist — record
            // the loss honestly instead. The proven candidate makes this window narrow.
            await service.writeApp(service.requireAppById(id), { containerId: '', containerStatus: 'removed' })
                .catch(() => undefined);
            fail('swap', error);
        }
    } else {
        // Nothing of an external app's process is the core's to replace; the pending
        // version exists because the new code already registered.
        updateRun.setStep(appHid, 'candidate', 'done');
        await putSettingsSchemaInForce(service, id, declaredSettings).catch((error: unknown) => fail('swap', error));
        updateRun.setStep(appHid, 'swap', 'done');
        updateRun.log(appHid, 'External app — no container to replace.');
    }

    // A new face travels with a new version, and a version that ships none takes the old one
    // with it. Best-effort on purpose: an otherwise-done update must not fail over its icon,
    // so a storage error only logs and keeps the recorded state.
    let updatedIconHid: string | undefined;
    let clearIcon = false;
    const recordedIconHid = String(app.values.icon ?? '') || undefined;
    if (icon) {
        try {
            const serviceUser = await UserService.getInstance().getUserByEmail(serviceUserEmail);
            updatedIconHid = await storeAppIcon(icon, serviceUser._hid.toString(), recordedIconHid);
            await syncAppUserAvatar(serviceUserEmail, updatedIconHid);
        } catch (e) {
            consoleWarn(`Updating the icon of "${app.name}" failed — keeping the recorded one: ${e instanceof Error ? e.message : String(e)}`);
        }
    } else if (recordedIconHid) {
        // The asset was the install's own creation, so it goes with the reference — asset
        // records have no garbage collection that would pick it up later. The reference is
        // cleared only once the disposal actually happened: cleared-but-not-deleted would be
        // an orphan no later run could ever reach again.
        try {
            await syncAppUserAvatar(serviceUserEmail, undefined);
            await discardIconAsset(recordedIconHid);
            clearIcon = true;
        } catch (e) {
            consoleWarn(`Removing the icon of "${app.name}" failed: ${e instanceof Error ? e.message : String(e)}`);
        }
    }

    // Only now is the new version installed: everything that can fail has run. Built from the
    // *current* record, not the one this method started with — the candidate's registration
    // refreshed version and endpoints, and persisting a stale copy would throw that away.
    const current = service.requireAppById(id);
    const updated = current.values;
    updated.version = pending.version;
    updated.installedVersion = pending.version;
    // The grant to act as the user follows the consented package: a version that drops the
    // ask revokes it, one that adds it was reviewed with it (`response` passed the checksum).
    updated.actAsUser = response.actAsUser === true ? true : undefined;
    // The public api follows the consented package too, but keeps the prefix the administrator chose
    // while the new version still asks for one.
    updated.publicApiPrefix = response.publicApi !== undefined ? (updated.publicApiPrefix ?? response.publicApi.prefix) : undefined;
    if (!reconcile) {
        // Consent given for the update is consent recorded for the installation. A reconcile
        // ran UNDER the recorded installation consent — moving an (empty) updateChecksum over
        // it would blank the very consent it verified against.
        updated.installationChecksum = String(updated.updateChecksum ?? '');
        updated.updateChecksum = undefined;
    }
    updated.containerId = containerId;
    if (updatedIconHid) {
        updated.icon = updatedIconHid;
    } else if (clearIcon) {
        updated.icon = undefined;
    }

    const changedApp = current.schema.build(updated, current.values);
    const index = service.allApps.findIndex((entry) => entry._hid.toString() === appHid);
    if (index >= 0) {
        service.allApps[index] = changedApp;
    }
    await persistApp(changedApp.values);
    service.forgetPendingUpdates();
    await service.recordVersion(current.values.name, pending.version);

    updateRun.setStep(appHid, 'nodeTypes', 'running');
    NodeTypeService.getInstance().registerAppNodeTypes();
    updateRun.setStep(appHid, 'nodeTypes', 'done');

    updateRun.finish(appHid, 'done');

    return { updated: true, version: pending.version };
}


/**
 * Wait for an app to report the given version through its registration.
 *
 * The registration is the strongest signal there is: it proves the process booted, read its
 * configuration and reached the api — everything a health probe would show, plus the version
 * that actually came up. Nothing here asks the container; the answer arrives on the register
 * endpoint and lands in the record, which is what this polls.
 */
async function awaitVersionReport(service: AppService, appHid: string, version: string, since: number): Promise<boolean> {
    const timeout = Number(getContainerRuntimeConfig().updateConfirmTimeoutMs ?? 90_000);
    const interval = Math.max(250, Math.min(2_000, Math.floor(timeout / 30)));
    const deadline = Date.now() + timeout;

    // A report only counts when it ARRIVED after the candidate started: a yml-deployed record
    // already carries the target as its version, and trusting the field alone would pass the
    // gate before the candidate ever booted — swapping in an image that never proved itself.
    const reported = (): boolean => {
        const current = service.getAppById(appHid);
        return String(current?.values.version ?? '') === version
            && (service.lastRegistrationAt(appHid)) > since;
    };

    while (Date.now() < deadline) {
        if (reported()) {
            return true;
        }
        await new Promise((resolve) => setTimeout(resolve, interval));
    }

    // One last look after the deadline: a report that raced the final sleep is a boot that
    // succeeded, and calling it a timeout would leave the record claiming a version nothing
    // runs — the worse mistake of the two.
    return reported();
}
