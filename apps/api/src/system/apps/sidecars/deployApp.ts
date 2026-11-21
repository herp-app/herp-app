import type { IAppManifestSidecar, IAppManifestVolume, IAppSidecarContainer } from 'herp-types';
import { sidecarEnvironmentKeys } from 'herp-types/app';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import type { ContainerSpec } from '../runtime/ContainerRuntime.js';
import { waitUntilConfirmed } from '../container/confirmWait.js';
import { appAlias, runContainer } from '../container/runContainer.js';
import { appContainerName, appNetworkName, appVolumeName, instanceLabels, isOwnContainer, sidecarContainerName, sidecarContainerNames } from '../container/containerNames.js';
import { inspectOwnContainerByName } from '../container/ownContainers.js';
import { activeSidecars, inOrderOf, sidecarBlockOfRecord, type ISidecarBlock } from './sidecarBlock.js';
import { SIDECAR_FAILED_STATUS, failedSidecar, reportOptionalSidecar, reportRecoveredSidecars, sidecarFailedOnRecord } from './sidecarReport.js';
import { SIDECAR_APP_LABEL, assertOwnNames, ensureSidecarImages, removeOwnByName, runSidecarOfDeploy } from './runSidecar.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Runs an app together with its sidecars (`deployApp`) and reads what really runs on the
 * host (`deploymentOnHost`).
 *
 * A sidecar with `startAfterApp` starts only after the app registered, for a sidecar that reads
 * what the app writes at its boot (a Samba config in a shared volume). After a host reboot docker
 * starts all containers in any order (`unless-stopped`). Samba then uses the config the app wrote
 * the last time. That is accepted. On a first install the record says installed before the
 * containers start (see install/performInstall.ts), so the app can read its settings at its first
 * boot and write that config from them.
 *
 * A deploy pulls every sidecar image and checks every name before it removes anything that runs. So
 * a pull that fails or a name that is taken leaves the old app and its sidecars running. When a later
 * step fails, the deploy removes the sidecars it started, and {@link deploymentOnHost} tells what
 * really runs, for the record.
 */

/** The smallest pause between two checks for the registration of the app. */
const MIN_REGISTRATION_PAUSE_MS = 100;

/** What a deploy of an app leaves running. */
export interface IAppDeployment {
    containerId: string;
    /** Undefined when no sidecar runs. */
    sidecarContainers?: Array<IAppSidecarContainer>;
}

/** How {@link deployApp} and {@link deployCandidate} run. */
export interface IDeployOptions {
    /** The consented block to start the sidecars from. */
    block: ISidecarBlock;
    /** The choice of this installation for the optional sidecars. */
    choices?: Record<string, boolean>;
    /** Where to tell what happened, like the install document. */
    log?: (message: string) => void;
    /**
     * Told about each optional sidecar that did not start, with its record entry. A caller whose
     * deploy fails later passes them to {@link deploymentOnHost}, so the record still shows them.
     */
    onFailedSidecar?: (entry: IAppSidecarContainer) => void;
}

/** The env that tells the app where its sidecars are. */
export function sidecarEnvironment(alias: string, active: ReadonlyArray<IAppManifestSidecar>, candidate = false): Record<string, string> {
    const env: Record<string, string> = {};
    for (const sidecar of active) {
        const keys = sidecarEnvironmentKeys(sidecar.name);
        env[keys.host] = sidecarContainerName(alias, sidecar.name, candidate);
        if (sidecar.port !== undefined) {
            env[keys.port] = String(sidecar.port);
        }
    }
    return env;
}

/** The named volumes the app container itself mounts: the ones with a path. */
export function appVolumeMounts(alias: string, volumes: ReadonlyArray<IAppManifestVolume> | undefined): ContainerSpec['volumes'] {
    const mounts = (volumes ?? [])
        .filter((volume) => volume.path)
        .map((volume) => ({ name: appVolumeName(alias, volume.name), path: String(volume.path) }));
    return mounts.length ? mounts : undefined;
}

/**
 * Wait until the app registered after `since`. The registration proves that the app booted, so it
 * wrote what a startAfterApp sidecar reads. Bound by the same timeout as the gate of an update.
 */
export function waitForRegistration(service: AppService, appHid: string, since: number): Promise<boolean> {
    return waitUntilConfirmed(() => service.lastRegistrationAt(appHid) > since, MIN_REGISTRATION_PAUSE_MS);
}

/**
 * Run an app with its sidecars, replacing what ran before. The install, the swap of an update, the
 * redeploy and the reconcile all come here.
 *
 * The order: first every image is pulled and every name is checked, before anything is removed.
 * Then the old sidecars go (the ones of the record and the ones of the new block), the network is
 * ensured, the sidecars start, then the app, then the startAfterApp sidecars once the app
 * registered. Without a running sidecar the app runs as before, and a network left from an earlier
 * version is removed. When a step after the removal fails, the sidecars started here are removed
 * again, so none of them keeps running with its published ports.
 */
export async function deployApp(service: AppService, app: App, options: IDeployOptions): Promise<IAppDeployment> {
    const runtime = service.containerRuntime;
    const alias = appAlias(app);
    const appHid = app._hid.toString();
    const network = appNetworkName(alias);
    const active = activeSidecars(options.block, options.choices);
    const previous = sidecarBlockOfRecord(app);
    const names = new Set([
        ...sidecarContainerNames(alias, previous.sidecars),
        ...sidecarContainerNames(alias, options.block.sidecars),
    ]);

    // Nothing that runs is removed before this passes. An optional sidecar whose image is not
    // there does not stop the deploy, it just does not start.
    const unpulled = await ensureSidecarImages(service, options.block, options.choices);
    await assertOwnNames(service, appHid, names);

    for (const recorded of (app.values.sidecarContainers ?? []).filter((entry) => entry.containerId)) {
        await runtime.remove(recorded.containerId).catch(() => undefined);
    }
    await removeOwnByName(service, appHid, names, options.log);

    const volumes = appVolumeMounts(alias, options.block.volumes);
    if (!active.length) {
        const containerId = await runContainer(service, app, { volumes });
        if (previous.sidecars?.length || app.values.sidecarContainers?.length) {
            // A version or a choice without sidecars: the network of the old ones is not needed.
            await runtime.removeNetwork(network).catch((error: unknown) =>
                options.log?.(`The network ${network} stays: ${errorMessage(error)}`));
        }
        return { containerId };
    }

    const sidecarContainers: Array<IAppSidecarContainer> = [];
    /** Note the entry of a sidecar of this deploy, and tell the caller when it did not start. */
    const note = (entry: IAppSidecarContainer): void => {
        sidecarContainers.push(entry);
        if (entry.containerStatus === SIDECAR_FAILED_STATUS) {
            options.onFailedSidecar?.(entry);
        }
    };
    for (const { sidecar, error } of unpulled) {
        reportOptionalSidecar(app, sidecar, 'did not start', error, { log: options.log, failedBefore: sidecarFailedOnRecord(app, sidecar.name) });
        note(failedSidecar(sidecar));
    }
    const toStart = active.filter((sidecar) => !unpulled.some((entry) => entry.sidecar.name === sidecar.name));
    try {
        await runtime.ensureNetwork(network, instanceLabels());
        for (const sidecar of toStart.filter((entry) => !entry.startAfterApp)) {
            const started = await runSidecarOfDeploy(service, app, sidecar, { network, log: options.log });
            note(started);
            if (started.containerId) {
                options.log?.(`Sidecar ${sidecar.label} started.`);
            }
        }

        const since = Date.now();
        // The env names every enabled sidecar, also one that did not start: the reconcile may bring
        // it back while this container runs, and the app keeps this env until its next deploy.
        const containerId = await runContainer(service, app, {
            env: sidecarEnvironment(alias, active),
            extraNetworks: [{ network, aliases: [alias] }],
            volumes,
        });

        const afterApp = toStart.filter((entry) => entry.startAfterApp);
        if (afterApp.length) {
            const registered = await waitForRegistration(service, appHid, since);
            if (!registered) {
                options.log?.('The app did not register in time. Its startAfterApp sidecars start anyway, with what the app wrote the last time.');
            }
            for (const sidecar of afterApp) {
                const started = await runSidecarOfDeploy(service, app, sidecar, { network, log: options.log });
                note(started);
                if (started.containerId) {
                    options.log?.(`Sidecar ${sidecar.label} started after the app.`);
                }
            }
        }
        reportRecoveredSidecars(app, active, sidecarContainers, options.log);
        return { containerId, sidecarContainers: inOrderOf(active, sidecarContainers) };
    } catch (error) {
        for (const started of sidecarContainers.filter((entry) => entry.containerId)) {
            await runtime.remove(started.containerId).catch(() => undefined);
        }
        // This fails while an app container is still in the network, and then the network stays.
        await runtime.removeNetwork(network).catch(() => undefined);
        throw error;
    }
}

/**
 * What runs under the names of an app now: its container and its sidecars. After a failed deploy
 * the record takes this, so it does not claim a removed app while the old one still runs, or the
 * other way round. `failed` are the optional sidecars the deploy could not start (see
 * {@link IDeployOptions.onFailedSidecar}). One of them that has no container here keeps its failed
 * entry, so the app page still shows that it did not start.
 */
export async function deploymentOnHost(
    service: AppService,
    app: App,
    block: ISidecarBlock,
    failed: ReadonlyArray<IAppSidecarContainer> = [],
): Promise<{ containerId: string; containerStatus: string; sidecarContainers: Array<IAppSidecarContainer> | null }> {
    const runtime = service.containerRuntime;
    const alias = appAlias(app);
    const appHid = app._hid.toString();
    const running = await inspectOwnContainerByName(runtime, appContainerName(alias));

    const sidecarContainers: Array<IAppSidecarContainer> = [];
    const names = new Set([...(app.values.sidecars ?? []), ...(block.sidecars ?? [])].map((sidecar) => sidecar.name));
    for (const name of names) {
        const info = await runtime.inspect(sidecarContainerName(alias, name)).catch(() => undefined);
        const failedEntry = failed.find((entry) => entry.name === name);
        if (info && info.labels?.[SIDECAR_APP_LABEL] === appHid && isOwnContainer(info)) {
            sidecarContainers.push({ name, containerId: info.containerId, containerStatus: info.state });
        } else if (failedEntry) {
            sidecarContainers.push(failedEntry);
        }
    }
    return {
        containerId: running?.containerId ?? '',
        containerStatus: running?.state ?? 'removed',
        sidecarContainers: sidecarContainers.length ? sidecarContainers : null,
    };
}
