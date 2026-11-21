import type App from '../model/App.js';
import type AppService from '../AppService.js';
import ContainerRuntimeService from '../runtime/ContainerRuntimeService.js';
import { getContainerRuntimeConfig, getServerConfigs } from '../../../serverconfig/index.js';
import { appConfigDirectory } from './appCredentials.js';
import { portsToPublish } from '../ingress/publishedPorts.js';
import type { ContainerSpec } from '../runtime/ContainerRuntime.js';
import { DEFAULT_CONFIGURATION_PATH } from 'herp-types/app';
import { mkdir } from 'fs/promises';
import * as Path from 'path';
import { appCandidateContainerName, appContainerName, withInstanceLabels } from './containerNames.js';
import { removeOwnContainerByName } from './ownContainers.js';

/**
 * @file Creating the container a managed app runs in — and the one an update runs as a candidate.
 *
 * Everything a container has to agree on lives here: the alias it runs under (container name,
 * network alias and config folder are all that one string), what it is told about where the core
 * is, the folder mounted into it, and which ports are published.
 *
 * With `containerRuntime.namespace` the container name on the docker host carries the prefix of
 * the instance (see `containerNames.ts`). The alias then stays the name the app answers to in the
 * network, and the container carries the label of the instance. A container under the name that is
 * not from this instance is not removed (see `ownContainers.ts`).
 *
 * The one place a real container is created, so install, update, redeploy and the boot reconcile
 * reach it by the same road. The candidate is the deliberate exception — same image, temporary
 * name, no published port, because the container it may replace still holds it.
 *
 * What the sidecars add comes in as extras (see sidecars.ts): the env with their addresses, the
 * network the app shares with them, and the named volumes of the app.
 */

/** What the sidecars of an app add to its container. */
export interface IAppContainerExtras {
    /** More env, on top of what every managed container is told. */
    env?: Record<string, string>;
    /** The network of the app and its sidecars. */
    extraNetworks?: ContainerSpec['extraNetworks'];
    /** The named volumes the app mounts. */
    volumes?: ContainerSpec['volumes'];
}

/** The extras as spec keys, without the empty ones. */
function extrasOf(extras: IAppContainerExtras | undefined): Pick<ContainerSpec, 'extraNetworks' | 'volumes'> {
    return {
        ...(extras?.extraNetworks?.length ? { extraNetworks: extras.extraNetworks } : {}),
        ...(extras?.volumes?.length ? { volumes: extras.volumes } : {}),
    };
}

/**
 * The port a managed container serves on.
 *
 * The SDK's default, and therefore what an image that says nothing else listens on. The core has to
 * decide this before the app runs — it writes the address into the record and, in dev, publishes
 * the port — so it is a convention rather than something discovered. An app that wants another one
 * overrides `app__server__port`, and then this is the wrong number: worth making per-app the day
 * one of them needs it.
 */
export const MANAGED_APP_PORT = 6100;

/**
 * Run the app's container, replacing whatever ran before.
 *
 * The one place a managed app's container is created, so an install and an update reach it
 * by the same road: the configuration is applied, the credentials are on disk, and then the code
 * is allowed to run. The old container is removed first because it holds the alias and, in dev,
 * the published port.
 *
 * @returns the container id the app runs under afterwards
 */
export async function runContainer(service: AppService, app: App, extras?: IAppContainerExtras): Promise<string> {
    const runtimeConfig = getContainerRuntimeConfig();
    const hostReachable = ContainerRuntimeService.getInstance().hostReachable;
    const image = String(app.values.image ?? '');
    const alias = appAlias(app);
    const name = appContainerName(alias);
    const port = Number(app.values.port ?? 6100);

    if (app.values.containerId) {
        await service.containerRuntime.remove(String(app.values.containerId)).catch(() => undefined);
    }
    // Also by name: the id on the record and the container holding the name can drift apart —
    // a swallowed remove failure, a hand-created container, a cleared id after a failed swap.
    // Whatever holds the name has to go, or the run below dies on a name conflict forever. With a
    // namespace only a container of this instance goes.
    await removeOwnContainerByName(service.containerRuntime, name).catch(() => undefined);

    const configDir = appConfigDirectory(alias);
    await mkdir(configDir, { recursive: true });

    const info = await service.containerRuntime.run({
        image,
        name,
        network: runtimeConfig.network,
        // With a namespace the container name carries the prefix. The app still answers to its alias.
        ...(name !== alias ? { aliases: [alias] } : {}),
        ...withInstanceLabels(),
        env: { ...containerEnvironment(alias, hostReachable), ...extras?.env },
        ports: portsToPublish(app, hostReachable, port),
        configMount: { hostPath: configDir, containerPath: await configMountPath(service, app) },
        ...extrasOf(extras),
    });

    return info.containerId;
}



/**
 * Run the new version as a candidate: same image, same config mount, a temporary name.
 *
 * The candidate proves the one thing the update must know before the old container goes: that
 * the new version comes up and reports itself. It publishes no port on purpose — the old
 * container still holds it — and its temporary name keeps it out of the alias; the api it has
 * to reach, it reaches outbound, which is the same road the real container takes.
 */
export async function runCandidate(service: AppService, app: App, extras?: IAppContainerExtras): Promise<string> {
    const runtimeConfig = getContainerRuntimeConfig();
    const hostReachable = ContainerRuntimeService.getInstance().hostReachable;
    const alias = appAlias(app);
    const name = appCandidateContainerName(alias);

    // A candidate a previous failed attempt left behind still holds the name.
    await removeOwnContainerByName(service.containerRuntime, name).catch(() => undefined);

    const configDir = appConfigDirectory(alias);
    await mkdir(configDir, { recursive: true });

    const info = await service.containerRuntime.run({
        image: String(app.values.image ?? ''),
        name,
        network: runtimeConfig.network,
        ...withInstanceLabels(),
        env: { ...containerEnvironment(alias, hostReachable), ...extras?.env },
        configMount: { hostPath: configDir, containerPath: await configMountPath(service, app) },
        ...extrasOf(extras),
    });
    return info.containerId;
}


/**
 * The one name a managed app's container lives under inside this herp instance.
 *
 * Assigned at add time and persisted as `alias`; the container name (with the prefix of the
 * namespace when one is set), its network alias (`HERP_APP_HOST`), the recorded host and the
 * config folder on this host all have to be this same value — the record's host is what the core calls, and docker's DNS resolves the
 * container *name*. Using the manifest's name for some of them, as the code once did, left a
 * app unreachable whenever the two differed. Falling back to the name covers records from
 * before the field existed, whose containers ran under the name.
 */
export function appAlias(app: App): string {
    return String(app.values.alias ?? app.name);
}


/**
 * What a managed container is told about where it is.
 *
 * `HERP_APP_HOST` is the address *others* reach it at, which it self-registers instead of
 * having a host entered by hand. Where the api is, it only has to be told when the api is not on
 * the same network: a host-run api is reached through the docker host, while on a shared network
 * the app's own configuration already points at it.
 */
export function containerEnvironment(alias: string, hostReachable: boolean): Record<string, string> {
    return hostReachable
        ? {
            HERP_APP_HOST: 'localhost',
            HERP_API_HOST: 'http://host.docker.internal',
            HERP_API_PORT: String(getServerConfigs()?.port ?? 5050),
        }
        : { HERP_APP_HOST: alias };
}


/**
 * Where to mount an app's config folder inside its container.
 *
 * The app names it — in its manifest, resolved against the directory it works in — and the
 * core wrote that down when it read the package. So this is not a guess: get it wrong and the
 * mount lands beside the folder the app actually reads, its credentials go into the
 * container's writable layer, and they are gone with the next update.
 *
 * Falling back to the working directory covers an app added before the record carried the
 * path. A configured value wins over both, for an image that keeps its configuration somewhere
 * other than where it works.
 */
export async function configMountPath(service: AppService, app: App): Promise<string> {
    const configured = getContainerRuntimeConfig().configMountPath;
    if (configured) {
        return configured;
    }

    const declared = String(app.values.configurationPath ?? '');
    if (declared) {
        return declared;
    }

    // Posix explicitly: the path is inside a linux container, whatever the host runs on.
    const workingDirectory = await service.containerRuntime.workingDirectory(String(app.values.image ?? ''));
    return Path.posix.join(workingDirectory || '/', DEFAULT_CONFIGURATION_PATH);
}
