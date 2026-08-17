import type Docker from "dockerode";
import { deriveNetworkAttachments, userNetworkOf, type IContainerCloneOverrides } from "./containerClone.js";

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
