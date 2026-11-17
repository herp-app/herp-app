import type { IAppManifestSidecar } from 'herp-types';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import { appAlias, runCandidate } from '../container/runContainer.js';
import { appNetworkName, candidateName, instanceLabels, sidecarContainerName } from '../container/containerNames.js';
import { activeSidecars, type ISidecarBlock } from './sidecarBlock.js';
import { removeOwnByName, runSidecarOfDeploy } from './runSidecar.js';
import { sidecarEnvironment, type IDeployOptions } from './deployApp.js';

/**
 * @file The candidate of an update and its `-next` sidecars: start them for the gate and clean up
 * after them.
 *
 * During the gate of an update the short names stay with the live sidecars: a `-next` sidecar gets
 * no short name, so the old app keeps reaching its own sidecars. The candidate reaches its `-next`
 * sidecars by the `_HOST` in its env. A candidate that uses the short name instead reaches the live
 * sidecar during the gate. That is fine for coming up and registering. At the swap the old sidecars
 * are removed and the new ones start with the short name, so from then on it reaches the new ones.
 *
 * The candidate of an update and its `-next` sidecars mount no named volume. During the gate the old
 * version still runs on these volumes. A candidate that writes its config at boot, or a second
 * database on the same data, would change or break the data of the live version, also when the gate
 * fails. So the candidate boots on empty storage. It only has to come up and register. An app whose
 * candidate cannot register without its old data fails the gate, and that is the safe side.
 */

/**
 * Run the candidate of an update with its sidecars as `-next`: in the same network, without
 * published ports, without named volumes and without short names (see the top of this file). Only
 * the sidecars that start before the app run for a candidate. The candidate only has to come up and
 * register, and a startAfterApp sidecar is not needed for that. An optional `-next` sidecar that does
 * not start is reported, and the candidate runs without it.
 *
 * @returns the container id of the candidate app
 */
export async function deployCandidate(service: AppService, app: App, options: IDeployOptions): Promise<string> {
    const alias = appAlias(app);
    const network = appNetworkName(alias);
    const active = activeSidecars(options.block, options.choices).filter((entry) => !entry.startAfterApp);

    await removeCandidateSidecars(service, app, options.block);
    const running: Array<IAppManifestSidecar> = [];
    if (active.length) {
        await service.containerRuntime.ensureNetwork(network, instanceLabels());
        for (const sidecar of active) {
            const started = await runSidecarOfDeploy(service, app, sidecar, { network, candidate: true, log: options.log });
            if (started.containerId) {
                running.push(sidecar);
            }
        }
    }
    return runCandidate(service, app, {
        env: sidecarEnvironment(alias, running, true),
        extraNetworks: active.length ? [{ network, aliases: [candidateName(alias)] }] : undefined,
    });
}

/** Remove the `-next` sidecars of an update candidate, of this block and of the record. */
export async function removeCandidateSidecars(service: AppService, app: App, block: ISidecarBlock): Promise<void> {
    const alias = appAlias(app);
    const names = [...(block.sidecars ?? []), ...(app.values.sidecars ?? [])]
        .map((sidecar) => sidecarContainerName(alias, sidecar.name, true));
    await removeOwnByName(service, app._hid.toString(), new Set(names));
}

/**
 * Clean up after a candidate that failed: its `-next` sidecars, and the network when the live app
 * runs no sidecar. In that case only the candidate created the network.
 */
export async function removeFailedCandidate(service: AppService, app: App, block: ISidecarBlock): Promise<void> {
    await removeCandidateSidecars(service, app, block);
    if (!app.values.sidecarContainers?.length) {
        await service.containerRuntime.removeNetwork(appNetworkName(appAlias(app))).catch(() => undefined);
    }
}
