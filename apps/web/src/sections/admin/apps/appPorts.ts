import type { IAppIngressPort, IAppPublishedPort } from "herp-types";

/**
 * @file Pure helpers of the ports dialog. An asked-for port belongs to the app container or to one
 * of its sidecars. Both can ask for the same port number, so the sidecar is part of the form key, of
 * the lookup of the current mapping and of the saved mapping.
 */

/** The form key for one asked-for port: the container it lives in, the port and the protocol. */
export const portFormKey = (entry: IAppIngressPort): string =>
    `${entry.sidecar ? `s_${entry.sidecar}_` : ""}p${entry.port}_${entry.protocol ?? "tcp"}`;

/** The mapping that is published today for an asked-for port, if any. */
export const publishedFor = (entry: IAppIngressPort, published: ReadonlyArray<IAppPublishedPort>): IAppPublishedPort | undefined =>
    published.find((port) =>
        Number(port.container) === entry.port
        && (port.protocol ?? "tcp") === (entry.protocol ?? "tcp")
        && (port.sidecar || undefined) === (entry.sidecar || undefined));

/**
 * The mappings to save from the submitted form. A port without a host port is not published. A
 * mapping of a sidecar names its sidecar.
 */
export const portsFromForm = (ingress: ReadonlyArray<IAppIngressPort>, submitted: Record<string, unknown>): Array<IAppPublishedPort> => {
    const ports: Array<IAppPublishedPort> = [];
    for (const entry of ingress) {
        const value = submitted[portFormKey(entry)] as { host?: unknown; bindAddress?: unknown } | undefined;
        const host = Number(value?.host);
        if (!host) {
            continue;
        }
        const bindAddress = String(value?.bindAddress ?? "").trim();
        ports.push({
            container: entry.port,
            host,
            protocol: entry.protocol ?? "tcp",
            ...(bindAddress ? { bindAddress } : {}),
            ...(entry.sidecar ? { sidecar: entry.sidecar } : {}),
        });
    }
    return ports;
};
