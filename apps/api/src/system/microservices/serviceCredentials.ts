import { chmod, mkdir, readFile, writeFile } from 'fs/promises';
import * as Os from 'os';
import * as Path from 'path';
import { getContainerRuntimeConfig, getServerConfigs } from '../../serverconfig/index.js';

/**
 * @file Give a managed service its credentials before it has ever run.
 *
 * A service that is not running cannot be handed anything over http, and a managed one deliberately
 * is not: it starts after the operator has agreed to install it. So the credentials go where it
 * will look for them — the folder on this host that its container mounts as its own configuration.
 *
 * The file is the one the SDK's configuration manager reads, so the shape below is a contract
 * between the two. It is nconf's: a `service` namespace holding what the service was given. Only
 * `connection` is written; everything else the service defaults or is told by its environment.
 */

/** The file inside the mounted folder that the SDK reads its configuration from. */
const CONFIG_FILE = 'config.json';

/**
 * The host folder bind-mounted into a managed service's container.
 *
 * The name segment comes from a manifest, i.e. from an image somebody pushed — hostile until proven
 * otherwise. The manifest parser already restricts it to a harmless character set; this asserts the
 * result anyway, because this is the line where a `../` in a name would turn into a write outside
 * the service data folder, credentials included.
 */
export function serviceConfigDirectory(serviceName: string): string {
    const runtimeConfig = getContainerRuntimeConfig();
    const base = Path.resolve(runtimeConfig.serviceDataPath ?? 'data/services');
    const directory = Path.resolve(base, serviceName, 'configuration');

    if (!directory.startsWith(base + Path.sep)) {
        throw new Error(`Service name "${serviceName}" resolves outside the service data folder — refusing to touch "${directory}".`);
    }

    return directory;
}


/**
 * Where a service should call the api — from inside the container network, never the public address.
 *
 * Keeping that traffic internal is what makes the firewall simple: a service container needs no route
 * out at all, so it can be denied one. Which means the core has to say how it is reachable *there*,
 * and the two ways it can know are configuration and its own hostname. In a user-defined network,
 * docker's embedded DNS resolves a container by the hostname it carries, so the guess usually holds
 * — but only usually, which is why the configured value wins and why the caller is told which of the
 * two it got.
 */
export function internalApiAddress(): { host: string; port: number; configured: boolean } {
    const port = Number(getServerConfigs()?.port ?? 5050);
    const configured = getContainerRuntimeConfig().apiAddress;

    if (configured) {
        // Written as a URL because that is how an operator thinks about an address, and stored split
        // because that is how the service's connector wants it.
        const url = new URL(configured);
        return {
            host: `${url.protocol}//${url.hostname}`,
            port: url.port ? Number(url.port) : port,
            configured: true,
        };
    }

    return { host: `http://${Os.hostname()}`, port, configured: false };
}

/**
 * Write a service's connection into the folder its container mounts.
 *
 * Both halves of it: who it is to the api, and where the api is. The address travels with the
 * credentials rather than as an environment variable so the service reads one thing from one place,
 * and so an operator can see and correct it in a file.
 *
 * Merged rather than overwritten: the folder survives container recreation and is the operator's to
 * edit — whatever else the service keeps in there is in the same file, and an install must not throw
 * it away. Anything unreadable is treated as absent, because a corrupt file is not a reason to leave
 * a freshly installed service without credentials.
 */
export async function writeServiceCredentials(
    serviceName: string,
    credentials: { apiKey: string; apiSecret: unknown; host: string; port: number },
): Promise<void> {
    const directory = serviceConfigDirectory(serviceName);
    const file = Path.join(directory, CONFIG_FILE);

    await mkdir(directory, { recursive: true });

    const existing = await readFile(file, 'utf8')
        .then((content) => JSON.parse(content) as Record<string, unknown>)
        .catch(() => ({} as Record<string, unknown>));

    const service = (existing.service ?? {}) as Record<string, unknown>;
    const connection = (service.connection ?? {}) as Record<string, unknown>;

    const merged = {
        ...existing,
        service: {
            ...service,
            connection: {
                ...connection,
                apiKey: credentials.apiKey,
                apiSecret: credentials.apiSecret,
                host: credentials.host,
                port: credentials.port,
            },
        },
    };

    // Owner-only: the file holds live credentials and lives as a plain file on the host. The
    // container reads it through the bind mount as root (the default), which mode does not stop —
    // an image that drops to another uid has to match the api's, and says so in its own docs.
    await writeFile(file, JSON.stringify(merged, null, 4), { encoding: 'utf8', mode: 0o600 });
    await chmod(file, 0o600).catch(() => undefined);
}

/**
 * Whether a handed-over connection exists for this service on THIS host.
 *
 * The crispest environment marker there is: the credentials file never travels with a
 * configuration deploy, so its absence on a record that claims installed is exactly the
 * fresh-environment case the boot reconciler converges. Unreadable counts as absent.
 */
export async function hasServiceCredentials(serviceName: string): Promise<boolean> {
    const file = Path.join(serviceConfigDirectory(serviceName), CONFIG_FILE);
    const existing = await readFile(file, 'utf8')
        .then((content) => JSON.parse(content) as Record<string, unknown>)
        .catch(() => undefined);
    const service = existing?.service as Record<string, unknown> | undefined;
    const connection = service?.connection as Record<string, unknown> | undefined;
    return Boolean(connection?.apiKey);
}

/**
 * Take a service's connection out of the file again — the uninstall's half of the handover.
 *
 * The mirror of the merge above, and just as careful: only `service.connection` goes, everything
 * else in the file is the operator's or the service's own and survives. The credentials themselves
 * are already dead by then — the user they belong to is deleted, and authentication reads that —
 * so this is hygiene, not the lock: a copy of dead credentials has no business outliving them.
 *
 * A file (or folder) that is not there is success, not an error — the uninstall retries.
 */
export async function removeServiceCredentials(serviceName: string): Promise<void> {
    const directory = serviceConfigDirectory(serviceName);
    const file = Path.join(directory, CONFIG_FILE);

    const existing = await readFile(file, 'utf8')
        .then((content) => JSON.parse(content) as Record<string, unknown>)
        .catch(() => undefined);
    if (!existing) {
        return;
    }

    const service = (existing.service ?? {}) as Record<string, unknown>;
    if (service.connection === undefined) {
        return;
    }
    delete service.connection;

    const cleaned = { ...existing, service };
    await writeFile(file, JSON.stringify(cleaned, null, 4), { encoding: 'utf8', mode: 0o600 });
    await chmod(file, 0o600).catch(() => undefined);
}
