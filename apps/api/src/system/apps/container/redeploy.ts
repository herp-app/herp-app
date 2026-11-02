import type AppService from '../AppService.js';
import type { IAppManifest } from 'herp-types';
import AppError from '../AppError.js';
import { runContainer } from './runContainer.js';
import { readManifestFromImage } from '../package/installationSource.js';
import { declaredSettingsSchema, putSettingsSchemaInForce } from '../settings/settingsSchema.js';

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
            + `nothing was redeployed. ${error instanceof Error ? error.message : String(error)}`,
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

    // In force before the container starts: the new process may read its settings as it boots.
    const declared = declaredSettingsSchema(manifest.settings, app);
    const inForce = await putSettingsSchemaInForce(service, id, declared);

    try {
        const containerId = await runContainer(service, inForce);
        await service.writeApp(service.requireAppById(id), { containerId, containerStatus: 'running' });
        return { containerId };
    } catch (error) {
        // Same protocol as the update's swap: the old container is already gone here, and a
        // dead id on the record would make every later start/stop/state call lie.
        await service.writeApp(service.requireAppById(id), { containerId: '', containerStatus: 'removed' })
            .catch(() => undefined);
        throw error;
    }
}
