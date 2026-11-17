import type Docker from "dockerode";
import type { ContainerSpec } from "./ContainerRuntime.js";
import { deriveNetworkAttachments, userNetworkOf, type IContainerCloneOverrides } from "./containerClone.js";

/**
 * @file The network helpers over docker. A clone joins the networks of its source, a container
 * joins the extra networks of its spec, both between create and start. The network an app shares
 * with its sidecars is created only when it is missing and removed where a missing one is fine.
 */

/** The HTTP status code of a dockerode error, when it has one. */
export function dockerStatusCode(error: unknown): number | undefined {
    if (error && typeof error === "object" && "statusCode" in error) {
        const code = (error as { statusCode?: unknown }).statusCode;
        return typeof code === "number" ? code : undefined;
    }
    return undefined;
}

/**
 * Attach a freshly created clone to every network its source sits on beyond the one `createContainer`
 * already wired.
 *
 * `createContainer` connects only the NetworkMode network, but the core lives on several (the
 * internal DB net to reach mongodb/meilisearch, the app-proxy net that carries its `herp-api` alias,
 * possibly an ingress net). Both self-update siblings need the rest connected — under the aliases
 * `deriveNetworkAttachments` derives — before start: the candidate to resolve `mongodb` and report
 * back to `herp-api`, the swap replacement to come up as a fully-networked core. Kept here, called by
 * both `DockerContainerRuntime.runFrom` (candidate) and `updater.ts` (swap), so the rule lives once.
 *
 * Must run after create and before start; a network connect on a created-but-unstarted container is
 * exactly what docker allows.
 */
export async function connectExtraNetworks(
    docker: Docker,
    containerId: string,
    source: Docker.ContainerInspectInfo,
    overrides: IContainerCloneOverrides,
): Promise<void> {
    const primaryNetwork = userNetworkOf(source);
    for (const attachment of deriveNetworkAttachments(source, overrides)) {
        if (attachment.network === primaryNetwork) {
            continue;
        }
        await docker.getNetwork(attachment.network).connect({
            Container: containerId,
            EndpointConfig: { Aliases: attachment.aliases },
        });
    }
}


/**
 * Join the extra networks of a spec, with their aliases. Like {@link connectExtraNetworks} it must
 * run after create and before start. Kept apart from it, because that one is bound to cloning the
 * core and this one only follows what a spec says.
 */
export async function connectSpecNetworks(
    docker: Docker,
    containerId: string,
    networks: ContainerSpec["extraNetworks"],
): Promise<void> {
    for (const entry of networks ?? []) {
        await docker.getNetwork(entry.network).connect({
            Container: containerId,
            EndpointConfig: { Aliases: entry.aliases ?? [] },
        });
    }
}

/**
 * Create a bridge network when it is missing. Not internal: a sidecar may need to reach out, and a
 * port of a sidecar can only be published from a network that is not internal. A create that
 * answers 409 lost a race with another flow that created the same network, which is fine. The
 * labels go on a network that is created here. A network that is there already keeps its own.
 */
export async function ensureDockerNetwork(docker: Docker, name: string, labels?: Record<string, string>): Promise<void> {
    try {
        await docker.getNetwork(name).inspect();
        return;
    } catch (error) {
        if (dockerStatusCode(error) !== 404) {
            throw error;
        }
    }
    try {
        const withLabels = labels && Object.keys(labels).length ? { Labels: labels } : {};
        await docker.createNetwork({ Name: name, Driver: "bridge", Internal: false, ...withLabels });
    } catch (error) {
        if (dockerStatusCode(error) !== 409) {
            throw error;
        }
    }
}

/** Remove a network. One that is already gone (404) is no failure. */
export async function removeDockerNetwork(docker: Docker, name: string): Promise<void> {
    try {
        await docker.getNetwork(name).remove();
    } catch (error) {
        if (dockerStatusCode(error) !== 404) {
            throw error;
        }
    }
}
