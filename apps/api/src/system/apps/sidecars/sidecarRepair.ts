import type { IAppManifestSidecar, IAppSidecarContainer } from 'herp-types';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import { ContainerState } from '../runtime/ContainerRuntime.js';
import { appAlias } from '../container/runContainer.js';
import { appNetworkName, appVolumeName, instanceLabels, sidecarContainerNames } from '../container/containerNames.js';
import { activeSidecars, inOrderOf, sidecarBlockOfRecord } from './sidecarBlock.js';
import { SIDECAR_FAILED_STATUS, reportRecoveredSidecars } from './sidecarReport.js';
import { removeOwnByName, runSidecarOfDeploy } from './runSidecar.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Keeps the sidecars of a running app in place and removes them at the uninstall.
 * `ensureSidecarsPresent` brings back a sidecar that is gone or does not run. `removeSidecars`
 * removes all of them with their network.
 */

/** The states of a container that is there but does not run. The reconcile starts such a sidecar again. */
const NOT_RUNNING: ReadonlySet<string> = new Set([ContainerState.Exited, ContainerState.Dead, ContainerState.Created]);

/**
 * Bring back the sidecars of an app whose container still runs, when one of them is gone. Only from
 * the record, and only when `agreed` confirms that the record still is what the operator agreed to.
 * It is asked only when a sidecar is missing, so a sweep where all runs reads no image. A
 * startAfterApp sidecar starts right away here: the app runs already. A sidecar whose container is
 * there but does not run (exited, dead or only created) counts as missing too. Docker does not bring
 * it back when herp stopped it. An optional sidecar that did not start before (status `failed`)
 * counts as missing and is tried again. When it fails again it stays a failed entry, and the
 * system log does not hear it again. When it runs again, the system log gets an info line. The
 * caller asks only while the app runs: a stopped app keeps its sidecars stopped.
 *
 * @returns the sidecar containers now, or undefined when nothing had to change or nothing may change
 */
export async function ensureSidecarsPresent(
    service: AppService,
    app: App,
    agreed: () => Promise<boolean>,
): Promise<Array<IAppSidecarContainer> | undefined> {
    const active = activeSidecars(sidecarBlockOfRecord(app), app.values.sidecarsEnabled);
    if (!active.length) {
        return undefined;
    }
    const network = appNetworkName(appAlias(app));
    const recorded = app.values.sidecarContainers ?? [];
    const present: Array<IAppSidecarContainer> = [];
    const missing: Array<IAppManifestSidecar> = [];
    for (const sidecar of active) {
        const entry = recorded.find((container) => container.name === sidecar.name);
        // A failed entry is not asked about: it may have no container at all.
        const info = entry?.containerId && entry.containerStatus !== SIDECAR_FAILED_STATUS
            ? await service.containerRuntime.inspect(entry.containerId).catch(() => undefined)
            : undefined;
        if (entry && info && !NOT_RUNNING.has(info.state)) {
            present.push(entry);
        } else {
            missing.push(sidecar);
        }
    }
    if (!missing.length || !await agreed()) {
        return undefined;
    }
    await service.containerRuntime.ensureNetwork(network, instanceLabels());
    for (const sidecar of missing) {
        present.push(await runSidecarOfDeploy(service, app, sidecar, { network }));
    }
    reportRecoveredSidecars(app, missing, present);
    return inOrderOf(active, present);
}

/**
 * Remove every sidecar of an app and its network, for the uninstall. The volumes stay: they hold
 * data, and a reinstall finds it again. Removing them is the operator's call on the docker host.
 */
export async function removeSidecars(service: AppService, app: App, log?: (message: string) => void): Promise<void> {
    const alias = appAlias(app);
    const block = sidecarBlockOfRecord(app);
    const recorded = app.values.sidecarContainers ?? [];
    if (!block.sidecars?.length && !recorded.length) {
        return;
    }
    for (const entry of recorded.filter((item) => item.containerId)) {
        await service.containerRuntime.remove(entry.containerId).catch(() => undefined);
    }
    await removeOwnByName(service, app._hid.toString(), sidecarContainerNames(alias, block.sidecars), log);
    const network = appNetworkName(alias);
    await service.containerRuntime.removeNetwork(network).catch((error: unknown) =>
        log?.(`The network ${network} stays: ${errorMessage(error)}`));
    if (block.volumes?.length) {
        log?.(`The volumes stay on the docker host: ${block.volumes.map((volume) => appVolumeName(alias, volume.name)).join(', ')}.`);
    }
}
