import { chmod, mkdir, readFile, writeFile } from 'fs/promises';
import * as Os from 'os';
import * as Path from 'path';
import { getContainerNamespace, getContainerRuntimeConfig, getServerConfigs } from '../../../serverconfig/index.js';

/**
 * @file Give a managed app its credentials before it has ever run.
 *
 * An app that is not running cannot be handed anything over http, and a managed one deliberately
 * is not: it starts after the operator has agreed to install it. So the credentials go where it
 * will look for them — the folder on this host that its container mounts as its own configuration.
 *
 * The file is the one the SDK's configuration manager reads, so the shape below is a contract
 * between the two. It is nconf's: a `app` namespace holding what the app was given. Only
 * `connection` is written; everything else the app defaults or is told by its environment.
 */

/** The file inside the mounted folder that the SDK reads its configuration from. */
const CONFIG_FILE = 'config.json';

/**
 * The host folder bind-mounted into a managed app's container.
 *
 * The name segment comes from a manifest, i.e. from an image somebody pushed — hostile until proven
 * otherwise. The manifest parser already restricts it to a harmless character set; this asserts the
 * result anyway, because this is the line where a `../` in a name would turn into a write outside
 * the app data folder, credentials included.
 *
 * With `containerRuntime.namespace` the folder is `<appDataPath>/<namespace>/<alias>/configuration`.
 */
export function appConfigDirectory(appName: string): string {
    const runtimeConfig = getContainerRuntimeConfig();
    // With a namespace the folders of this instance lie in a subfolder of their own, so two
    // instances that share one data path never write into the folder of the same alias.
    const base = Path.resolve(runtimeConfig.appDataPath ?? 'data/apps', getContainerNamespace());
    const directory = Path.resolve(base, appName, 'configuration');

    if (!directory.startsWith(base + Path.sep)) {
        throw new Error(`App name "${appName}" resolves outside the app data folder — refusing to touch "${directory}".`);
    }

    return directory;
}


/**
 * Where an app should call the api — from inside the container network, never the public address.
 *
 * Keeping that traffic internal is what makes the firewall simple: an app container needs no route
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
        // because that is how the app's connector wants it.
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
 * Write an app's connection into the folder its container mounts.
 *
 * Both halves of it: who it is to the api, and where the api is. The address travels with the
 * credentials rather than as an environment variable so the app reads one thing from one place,
 * and so an operator can see and correct it in a file.
 *
 * Merged rather than overwritten: the folder survives container recreation and is the operator's to
 * edit — whatever else the app keeps in there is in the same file, and an install must not throw
 * it away. Anything unreadable is treated as absent, because a corrupt file is not a reason to leave
 * a freshly installed app without credentials.
 */
export async function writeAppCredentials(
    appName: string,
    credentials: { apiKey: string; apiSecret: unknown; host: string; port: number },
): Promise<void> {
    const directory = appConfigDirectory(appName);
    const file = Path.join(directory, CONFIG_FILE);

    await mkdir(directory, { recursive: true });

    const existing = await readFile(file, 'utf8')
        .then((content) => JSON.parse(content) as Record<string, unknown>)
        .catch(() => ({} as Record<string, unknown>));

    const app = (existing.app ?? {}) as Record<string, unknown>;
    const connection = (app.connection ?? {}) as Record<string, unknown>;

    const merged = {
        ...existing,
        app: {
            ...app,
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
 * Whether a handed-over connection exists for this app on THIS host.
 *
 * The crispest environment marker there is: the credentials file never travels with a
 * configuration deploy, so its absence on a record that claims installed is exactly the
 * fresh-environment case the boot reconciler converges. Unreadable counts as absent.
 */
export async function hasAppCredentials(appName: string): Promise<boolean> {
    const file = Path.join(appConfigDirectory(appName), CONFIG_FILE);
    const existing = await readFile(file, 'utf8')
        .then((content) => JSON.parse(content) as Record<string, unknown>)
        .catch(() => undefined);
    const app = existing?.app as Record<string, unknown> | undefined;
    const connection = app?.connection as Record<string, unknown> | undefined;
    return Boolean(connection?.apiKey);
}

/**
 * Take an app's connection out of the file again — the uninstall's half of the handover.
 *
 * The mirror of the merge above, and just as careful: only `app.connection` goes, everything
 * else in the file is the operator's or the app's own and survives. The credentials themselves
 * are already dead by then — the api key they name is soft-deleted, and authentication reads that —
 * so this is hygiene, not the lock: a copy of dead credentials has no business outliving them.
 *
 * A file (or folder) that is not there is success, not an error — the uninstall retries.
 */
export async function removeAppCredentials(appName: string): Promise<void> {
    const directory = appConfigDirectory(appName);
    const file = Path.join(directory, CONFIG_FILE);

    const existing = await readFile(file, 'utf8')
        .then((content) => JSON.parse(content) as Record<string, unknown>)
        .catch(() => undefined);
    if (!existing) {
        return;
    }

    const app = (existing.app ?? {}) as Record<string, unknown>;
    if (app.connection === undefined) {
        return;
    }
    delete app.connection;

    const cleaned = { ...existing, app };
    await writeFile(file, JSON.stringify(cleaned, null, 4), { encoding: 'utf8', mode: 0o600 });
    await chmod(file, 0o600).catch(() => undefined);
}
