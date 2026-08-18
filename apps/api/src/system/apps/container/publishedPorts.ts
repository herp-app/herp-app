import type { IAppManifestIngress, IAppPublishedPort } from 'herp-types';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import type { ContainerSpec } from '../runtime/ContainerRuntime.js';
import AppError from '../AppError.js';
import { readManifestFromImage } from '../package/installationSource.js';

/**
 * @file The two halves of ingress: what an app asks for, and what this host does about it.
 *
 * An app declares the ports it needs reachable from outside herp; the operator decides which of
 * them are published, under which host port and on which interface. Everything the app may not
 * decide lives in this file, which is why the checks read as refusals — a port nothing serves, a
 * number that is not a port, one another app already holds.
 */


/**
 * What an app asks to have reachable from outside — its manifest's ingress, as the image states it.
 *
 * Read from the image rather than remembered on the record, for the same reason the version is:
 * the image is what will run, and a redeploy or an update can change what it asks for. An app
 * that asks for nothing answers with nothing, and an unreadable image is an error the operator
 * has to see — not silently "asks for nothing", which would look like consent.
 */
export async function getIngress(service: AppService, id: string): Promise<Array<IAppManifestIngress>> {
    const app = service.requireAppById(id);
    if (!app.values.managed) {
        return [];
    }
    const manifest = await readManifestFromImage(service.containerRuntime, String(app.values.image ?? ''));
    return manifest.ingress ?? [];
}


/**
 * Publish (or stop publishing) an app's ports on the docker host — the operator's half of ingress.
 *
 * The app asked, in its manifest; this is the answer, and everything the app may not decide
 * lives here: which host port, on which interface, and whether at all. Nothing is opened by
 * installing — an empty list is the default and always a valid answer.
 *
 * Written to the record, applied when the container is next created. Deliberately not a restart:
 * docker cannot rebind a running container, and quietly recreating one because a settings form
 * was saved is not something an operator asked for. The redeploy is theirs to trigger.
 */
export async function setPublishedPorts(service: AppService, id: string, ports: Array<IAppPublishedPort>): Promise<App> {
    const app = service.requireAppById(id);
    if (!app.values.managed) {
        throw new AppError('badData', 'Only an app whose container the core runs can publish ports — an external app listens where its own host lets it.');
    }

    const declared = await getIngress(service, id);
    const cleaned: Array<IAppPublishedPort> = [];

    for (const entry of ports) {
        const container = Number(entry.container);
        const host = Number(entry.host);
        const protocol = entry.protocol ?? 'tcp';

        const match = declared.find((ingress) => ingress.port === container && (ingress.protocol ?? 'tcp') === protocol);
        if (!match) {
            throw new AppError(
                'badData',
                `This app does not serve ${container}/${protocol} — it declares ${declared.length ? declared.map((ingress) => `${ingress.port}/${ingress.protocol ?? 'tcp'}`).join(', ') : 'no ingress at all'}.`
                + ` Publishing a port nothing listens on would only open the host.`,
            );
        }
        if (!Number.isInteger(host) || host < 1 || host > 65535) {
            throw new AppError('badData', `"${entry.host}" is not a host port (1-65535).`);
        }
        if (cleaned.some((other) => other.container === container && (other.protocol ?? 'tcp') === protocol)) {
            throw new AppError('badData', `${container}/${protocol} is mapped twice — a container port appears on the host once.`);
        }

        cleaned.push({
            container,
            host,
            protocol,
            ...(entry.bindAddress?.trim() ? { bindAddress: entry.bindAddress.trim() } : {}),
        });
    }

    assertNoPortConflict(service, app, cleaned);

    return await service.writeApp(app, { publishedPorts: cleaned });
}


/**
 * Refuse a mapping another app on this host already holds.
 *
 * Docker would refuse it too, but only when the container is created — which is during an
 * install or a redeploy, with the old container already gone. Caught here it is a message in a
 * settings form; caught there it is a failed deployment. Two bindings collide when they share
 * host port and protocol AND their interfaces overlap — and "all interfaces" overlaps with
 * every address, which is exactly why the default is the one that collides most.
 */
function assertNoPortConflict(service: AppService, app: App, ports: Array<IAppPublishedPort>): void {
    const overlaps = (a?: string, b?: string): boolean => !a || !b || a === b;

    for (const port of ports) {
        for (const other of service.allApps) {
            if (other._hid.toString() === app._hid.toString()) {
                continue;
            }
            const taken = (other.values.publishedPorts ?? []).find((entry) =>
                Number(entry.host) === port.host
                && (entry.protocol ?? 'tcp') === (port.protocol ?? 'tcp')
                && overlaps(entry.bindAddress, port.bindAddress),
            );
            if (taken) {
                throw new AppError(
                    'badData',
                    `Host port ${port.host}/${port.protocol ?? 'tcp'}${port.bindAddress ? ` on ${port.bindAddress}` : ''} is already published by "${other.values.label || other.values.name}".`
                    + ` Pick another port, or bind the two to different interfaces.`,
                );
            }
        }
    }
}


/**
 * What this container publishes on the host: what the operator opened, plus dev's own port.
 *
 * Two unrelated reasons to publish meet here. The operator's mapping is the app's own ingress —
 * something outside herp has to reach it, and an operator agreed to exactly these ports on
 * exactly these interfaces. The dev port is the core's: an api running off the docker network
 * reaches a managed app only through the host, so its api port is published for that alone. The
 * mapping wins if it happens to name the same container port, because it carries a bind address
 * and the dev fallback does not.
 */
export function portsToPublish(app: App, hostReachable: boolean, apiPort: number): ContainerSpec['ports'] {
    const published = (app.values.publishedPorts ?? []).map((entry) => ({
        container: Number(entry.container),
        host: Number(entry.host),
        ...(entry.bindAddress ? { bindAddress: String(entry.bindAddress) } : {}),
        ...(entry.protocol ? { protocol: entry.protocol } : {}),
    }));

    if (hostReachable && !published.some((entry) => entry.container === apiPort)) {
        published.push({ container: apiPort, host: apiPort });
    }

    return published.length ? published : undefined;
}
