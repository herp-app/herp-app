import type AppService from '../AppService.js';
import type { IAppManifest, IAppSidecarContainer } from 'herp-types';
import AppError from '../AppError.js';
import { sidecarBlockOf } from 'herp-types/app';
import { readManifestFromImage } from '../package/installationSource.js';
import { deployApp, deploymentOnHost, sameSidecarBlock, sidecarBlockOfRecord } from '../sidecars/sidecars.js';
import { declaredSettingsSchema, putSettingsSchemaInForce } from '../settings/settingsSchema.js';
import { announceAppState } from '../live/appState.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Rebuild the image under the same tag, redeploy, watch it run — the developer's loop.
 *
 * An update cannot express this: updates are keyed by version, and a rebuild under the same version
 * is "you already have this". So this recreates the container from the image as it lies on the host
 * and touches nothing else — no configuration, no credentials, no consent. An image that carries a
 * different version is refused, because that is an update and belongs to the operator's review.
 *
 * The one thing it does take from the image is the settings schema its manifest declares: a rebuild
 * under the same version is how a developer changes it. It goes in force before the container
 * starts, so the new process reads its settings under it; a block this core cannot use refuses the
 * redeploy before anything is written. An image whose manifest cannot be read is refused: its
 * version is unknown, and the version gate is the whole promise of a redeploy.
 *
 * A redeploy that ran is announced with `app:state`, also when the new container failed to start,
 * because the old one is gone then too. A refused redeploy changed nothing and sends nothing.
 *
 * The sidecars start from the record, never from the image: they are the operator's consent. An
 * image whose sidecar block differs from the record is refused like a new version. A changed
 * block is an update and needs the operator's review. A redeploy that fails writes down what really
 * runs afterwards: the old app still runs when the failure came before anything was removed. An
 * optional sidecar that did not start in it keeps its failed entry.
 */

/**
 * Recreate a managed app's container from the image as it is on this host.
 *
 * The developer's loop: rebuild the image under the same tag, redeploy, watch it run. An
 * update cannot express this on purpose — updates are keyed by version, and a rebuild under
 * the same version is "you already have this". The configuration, credentials and consent stay
 * exactly where they were; only the container is recreated, the same way the update's swap does
 * it. The tag is trusted the way the operator's own docker host is trusted; a pinned production
 * install never needs this.
 */
export async function redeployApp(service: AppService, id: string): Promise<{ containerId: string }> {
    const app = service.requireAppById(id);
    if (!app.values.managed) {
        throw new AppError('badData', 'Only an app whose container the core runs can be redeployed.');
    }
    if (!app.values.installed) {
        throw new AppError('badData', 'The app is not installed — install it instead of redeploying it.');
    }

    // Strictly the same-version loop it is documented as. An image carrying a different
    // version is an update — and letting it run here would register that version ahead of
    // the update's candidate, satisfying the gate before the candidate ever boots. A manifest
    // that cannot be read is refused, not waved through: whatever the tag points at would run unchecked.
    let manifest: IAppManifest;
    try {
        manifest = await readManifestFromImage(service.containerRuntime, String(app.values.image ?? ''));
    } catch (error) {
        throw new AppError(
            'badData',
            `The manifest of ${String(app.values.image ?? 'the image')} cannot be read, so its version cannot be checked — `
            + `nothing was redeployed. ${errorMessage(error)}`,
        );
    }
    const packaged = manifest.version ?? '';
    const installedVersion = service.installedVersionOf(app);
    if (packaged && installedVersion && packaged !== installedVersion) {
        throw new AppError(
            'badData',
            `The image carries version ${packaged} while ${installedVersion} is installed — that is an update. `
            + `Review and apply it instead of redeploying.`,
        );
    }

    // The sidecars are the operator's consent. A rebuild that changes them is an update, even
    // under the same version, so it is refused before anything is written.
    if (!sameSidecarBlock(sidecarBlockOf(manifest), sidecarBlockOfRecord(app))) {
        throw new AppError(
            'badData',
            'The image asks for other sidecars or volumes than the ones that were agreed to — that is an update. '
            + 'Raise the version of the app, then review and apply the update.',
        );
    }

    // In force before the container starts: the new process may read its settings as it boots.
    const declared = declaredSettingsSchema(manifest.settings, app);
    const inForce = await putSettingsSchemaInForce(service, id, declared);

    const failedSidecars: Array<IAppSidecarContainer> = [];
    try {
        const deployment = await deployApp(service, inForce, {
            block: sidecarBlockOfRecord(inForce),
            choices: inForce.values.sidecarsEnabled,
            onFailedSidecar: (entry) => failedSidecars.push(entry),
        });
        await service.writeApp(service.requireAppById(id), {
            containerId: deployment.containerId,
            containerStatus: 'running',
            sidecarContainers: deployment.sidecarContainers ?? null,
        });
        return { containerId: deployment.containerId };
    } catch (error) {
        // Same protocol as the update's swap: the record takes what really runs now. That is the
        // old container when nothing was removed yet, or nothing, and never a dead id.
        const failed = service.requireAppById(id);
        await deploymentOnHost(service, failed, sidecarBlockOfRecord(failed), failedSidecars)
            .then((onHost) => service.writeApp(service.requireAppById(id), onHost))
            .catch(() => undefined);
        throw error;
    } finally {
        announceAppState(app._hid.toString());
    }
}
