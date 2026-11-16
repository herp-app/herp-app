import { sidecarEnvironmentKeys } from "herp-types/app";

/**
 * @file Where a sidecar the core started for this app is reached. The core tells the app with
 * `HERP_SIDECAR_<NAME>_HOST` and `_PORT` when it starts the container. This reads them, so an app
 * does not build the env names itself. A sidecar the core did not start has no address.
 */

/** The address of a running sidecar, in the network of the app. */
export interface ISidecarAddress {
    /** The container name of the sidecar. */
    host: string;
    /** Only when the manifest gives the sidecar a port. */
    port?: number;
    /** `http://<host>:<port>`, only when there is a port. */
    url?: string;
}

/** A port number, or undefined. */
function portOf(value: string | undefined): number | undefined {
    const port = value?.trim() ? Number(value) : NaN;
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined;
}

/**
 * The address of the sidecar `name` from the env the core started the app with.
 *
 * @returns undefined when the core did not start the sidecar
 */
export function sidecarAddress(name: string, env: Readonly<Record<string, string | undefined>> = process.env): ISidecarAddress | undefined {
    const keys = sidecarEnvironmentKeys(name);
    const host = env[keys.host]?.trim();
    if (!host) {
        return undefined;
    }
    const port = portOf(env[keys.port]);
    return port === undefined ? { host } : { host, port, url: `http://${host}:${port}` };
}
