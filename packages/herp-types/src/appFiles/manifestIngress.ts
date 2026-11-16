import type { IAppManifest, IAppManifestIngress } from "../IAppManifest.js";

/**
 * @file Checks the ingress ports a manifest declares.
 * Used for the ports of the app and for the ports of each sidecar.
 * Internal to this folder, not part of the barrel.
 */

/**
 * What a declared ingress port has to look like.
 *
 * Checked here rather than where a port is published, because this is the side that can still be
 * fixed by the author: a manifest that asks for port "http" or for 70000 is a packaging mistake,
 * and it should fail at their own startup instead of turning into an unexplained container that
 * refuses to be created on someone else's host. Only the *declaration* is validated — whether a
 * host port is free is an operator-side question and belongs to the mapping, not to the package.
 */
export function assertIngress(manifest: IAppManifest, source: string): void {
    assertIngressList(manifest.ingress, source);
}

/** The ingress rules for one list of ports: the app's, or the one of a sidecar. */
export function assertIngressList(ingress: Array<IAppManifestIngress> | undefined, source: string): void {
    if (ingress === undefined) {
        return;
    }
    if (!Array.isArray(ingress)) {
        throw new Error(`"${source}": ingress must be a list of ports the app needs reachable from outside.`);
    }

    const seen = new Set<string>();
    for (const entry of ingress) {
        if (!entry || typeof entry !== 'object') {
            throw new Error(`"${source}": every ingress entry is a mapping with at least "port" and "label".`);
        }
        if (!Number.isInteger(entry.port) || entry.port < 1 || entry.port > 65535) {
            throw new Error(`"${source}": ingress port "${entry.port}" is not a port number (1-65535). It is the port INSIDE the container — the host port is the operator's.`);
        }
        if (typeof entry.label !== 'string' || !entry.label.trim()) {
            throw new Error(`"${source}": the ingress entry for port ${entry.port} needs a label — it is what the operator reads when deciding whether to open it.`);
        }
        if (entry.protocol !== undefined && entry.protocol !== 'tcp' && entry.protocol !== 'udp') {
            throw new Error(`"${source}": ingress protocol "${entry.protocol}" for port ${entry.port} is neither "tcp" nor "udp".`);
        }
        const key = `${entry.port}/${entry.protocol ?? 'tcp'}`;
        if (seen.has(key)) {
            throw new Error(`"${source}": ingress declares ${key} twice — one entry per port, with the label saying what it is for.`);
        }
        seen.add(key);
    }
}
