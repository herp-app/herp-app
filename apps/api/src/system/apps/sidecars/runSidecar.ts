import type { IAppManifestSidecar, IAppSidecarContainer } from 'herp-types';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import AppError from '../AppError.js';
import { appAlias } from '../container/runContainer.js';
import { portsToPublish } from '../ingress/publishedPorts.js';
import { appVolumeName, isOwnContainer, sidecarContainerName, withInstanceLabels } from '../container/containerNames.js';
import { activeSidecars, isOptionalSidecar, type ISidecarBlock } from './sidecarBlock.js';
import { sidecarAliases } from './sidecarNames.js';
import { failedSidecar, reportOptionalSidecar, sidecarFailedOnRecord } from './sidecarReport.js';

/**
 * @file Starts one sidecar container: pulls its image, checks who owns its name and runs it.
 *
 * Each sidecar carries the labels `herp.app` (the hid of its app) and `herp.sidecar`. The app author
 * picks half of a sidecar's name, so a container under that name that does not carry the label of
 * this app is someone else's. herp never removes it, the deploy is refused instead. With
 * `containerRuntime.namespace` a sidecar carries the label of the herp instance too, and it must
 * match: the same app can be installed in two instances on one docker host.
 */

/** The label that names the app a sidecar belongs to. */
export const SIDECAR_APP_LABEL = 'herp.app';
/** The label that names the sidecar of a container. */
export const SIDECAR_NAME_LABEL = 'herp.sidecar';

/** The labels of a sidecar container. */
function sidecarLabels(appHid: string, sidecar: string): Record<string, string> {
    return { [SIDECAR_APP_LABEL]: appHid, [SIDECAR_NAME_LABEL]: sidecar };
}

/** Pull the image of a sidecar when it is not on this host. run() never pulls. */
async function ensureImage(service: AppService, image: string): Promise<void> {
    if (!await service.containerRuntime.imageId(image)) {
        await service.containerRuntime.pull(image);
    }
}

/**
 * Pull the images of the sidecars that run with this block, when they are not on this host. An
 * update calls it in its validation, so a missing image fails before the migrations run. Only the
 * image of a required sidecar fails it. An optional sidecar whose image cannot be pulled is returned
 * with the reason, and the deploy runs the app without it.
 */
export async function ensureSidecarImages(
    service: AppService,
    block: ISidecarBlock,
    choices?: Record<string, boolean>,
): Promise<Array<{ sidecar: IAppManifestSidecar; error: unknown }>> {
    const failed: Array<{ sidecar: IAppManifestSidecar; error: unknown }> = [];
    for (const sidecar of activeSidecars(block, choices)) {
        try {
            await ensureImage(service, sidecar.image);
        } catch (error) {
            if (!isOptionalSidecar(sidecar)) {
                throw error;
            }
            failed.push({ sidecar, error });
        }
    }
    return failed;
}

/** The container under this name: undefined when there is none, else whether it is a sidecar of this app. */
async function ownerOf(service: AppService, appHid: string, name: string): Promise<{ own: boolean } | undefined> {
    const info = await service.containerRuntime.inspect(name).catch(() => undefined);
    return info ? { own: info.labels?.[SIDECAR_APP_LABEL] === appHid && isOwnContainer(info) } : undefined;
}

/** Refuse when a container under one of these names runs that is not a sidecar of this app. */
export async function assertOwnNames(service: AppService, appHid: string, names: Iterable<string>): Promise<void> {
    for (const name of names) {
        const owner = await ownerOf(service, appHid, name);
        if (owner && !owner.own) {
            throw new AppError(
                'badData',
                `A container named "${name}" runs on this host, but it is not a sidecar of this app. herp does not remove it. `
                + 'Remove or rename it on the docker host, or choose another alias for this app.',
            );
        }
    }
}

/** Remove the sidecars of this app under these names. A container of someone else stays. */
export async function removeOwnByName(service: AppService, appHid: string, names: Iterable<string>, log?: (message: string) => void): Promise<void> {
    for (const name of names) {
        const owner = await ownerOf(service, appHid, name);
        if (!owner) {
            continue;
        }
        if (!owner.own) {
            log?.(`The container ${name} is not a sidecar of this app, so it stays.`);
            continue;
        }
        await service.containerRuntime.remove(name).catch(() => undefined);
    }
}

/**
 * Start one sidecar, replacing what held its name when that is a sidecar of this app. A candidate
 * publishes no port and mounts no named volume.
 */
async function runSidecar(
    service: AppService,
    app: App,
    sidecar: IAppManifestSidecar,
    options: { network: string; candidate?: boolean },
): Promise<IAppSidecarContainer> {
    const alias = appAlias(app);
    const appHid = app._hid.toString();
    const name = sidecarContainerName(alias, sidecar.name, options.candidate);
    await assertOwnNames(service, appHid, [name]);
    await service.containerRuntime.remove(name).catch(() => undefined);
    await ensureImage(service, sidecar.image);

    const volumes = options.candidate ? [] : (sidecar.volumes ?? []).map((mount) => ({
        name: appVolumeName(alias, mount.name),
        path: mount.path,
        ...(mount.readOnly ? { readOnly: true } : {}),
    }));
    const aliases = sidecarAliases(alias, sidecar, options.candidate);
    const info = await service.containerRuntime.run({
        image: sidecar.image,
        name,
        network: options.network,
        ...(aliases.length ? { aliases } : {}),
        ...(sidecar.env ? { env: { ...sidecar.env } } : {}),
        ...(sidecar.command ? { command: [...sidecar.command] } : {}),
        ...(sidecar.user ? { user: sidecar.user } : {}),
        ...(volumes.length ? { volumes } : {}),
        ...withInstanceLabels(sidecarLabels(appHid, sidecar.name)),
        ports: options.candidate ? undefined : portsToPublish(app, false, 0, sidecar.name),
    });
    return { name: sidecar.name, containerId: info.containerId, containerStatus: info.state };
}

/**
 * Start one sidecar of a deploy. An optional one that does not start is reported and comes back as
 * a failed entry. A required one fails the deploy. The status on the record of `app` decides what
 * the system log hears (see sidecarReport.ts). A candidate has no status there. That a sidecar
 * runs again is told by the caller once it is sure, see {@link reportRecoveredSidecars}.
 */
export async function runSidecarOfDeploy(
    service: AppService,
    app: App,
    sidecar: IAppManifestSidecar,
    options: { network: string; candidate?: boolean; log?: (message: string) => void },
): Promise<IAppSidecarContainer> {
    try {
        return await runSidecar(service, app, sidecar, options);
    } catch (error) {
        if (!isOptionalSidecar(sidecar)) {
            throw error;
        }
        const failedBefore = !options.candidate && sidecarFailedOnRecord(app, sidecar.name);
        const what = options.candidate ? 'did not start for the candidate of the update' : 'did not start';
        reportOptionalSidecar(app, sidecar, what, error, { log: options.log, failedBefore });
        return failedSidecar(sidecar);
    }
}
