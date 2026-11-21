import { getContainerNamespace } from '../../../serverconfig/index.js';

/**
 * @file The names a managed app lives under on the docker host: its container, the update
 * candidate, its sidecars, the network it shares with them and its named volumes.
 *
 * Every flow builds these names here, so they are the same everywhere.
 *
 * Two kinds of names must be told apart:
 * - The **alias** of an app is its name inside this herp instance. In the docker networks of the
 *   instance the app answers to it, the record holds it as host, and the folder of the app is named
 *   by it. The candidate helpers (`candidateName` and so on) work on this kind of name.
 * - The **docker name** is what the container, network or volume is called on the docker host.
 *   With `containerRuntime.namespace` set, it is the name with the prefix `<namespace>-` in front
 *   ({@link dockerName}). Without a namespace both kinds are the same, as before the key existed.
 *
 * Several herp instances can share one docker daemon this way. The prefix keeps their names apart.
 * The label {@link INSTANCE_LABEL} is the safety net: with a namespace the core removes a container
 * by its name only when it carries the label of this instance (see `ownContainers.ts`).
 */

/** The docker label that names the herp instance a container or network belongs to. */
export const INSTANCE_LABEL = 'herp.instance';

/**
 * The name on the docker host for a name inside this instance: with the prefix of the namespace
 * when one is set, else the name itself.
 */
export function dockerName(name: string): string {
    const namespace = getContainerNamespace();
    return namespace ? `${namespace}-${name}` : name;
}

/** The labels everything the core creates on the docker host carries. None without a namespace. */
export function instanceLabels(): Record<string, string> {
    const namespace = getContainerNamespace();
    return namespace ? { [INSTANCE_LABEL]: namespace } : {};
}

/**
 * The `labels` key of a container spec: the given labels plus the label of the instance. No key at
 * all when there is no label, so a spec without a namespace stays as it was.
 */
export function withInstanceLabels(labels: Record<string, string> = {}): { labels?: Record<string, string> } {
    const all = { ...labels, ...instanceLabels() };
    return Object.keys(all).length ? { labels: all } : {};
}

/**
 * Whether a container belongs to this instance. With a namespace it must carry the label of this
 * instance. Without one every container counts, as before the namespace existed.
 */
export function isOwnContainer(info: { labels?: Record<string, string> }): boolean {
    const namespace = getContainerNamespace();
    return !namespace || info.labels?.[INSTANCE_LABEL] === namespace;
}

/** The docker name of the container of an app. */
export function appContainerName(alias: string): string {
    return dockerName(alias);
}

/** The docker name of the update candidate of an app. */
export function appCandidateContainerName(alias: string): string {
    return dockerName(candidateName(alias));
}

/** The suffix of an update candidate. An alias may never end with it. */
export const CANDIDATE_SUFFIX = '-next';

/** The name of the update candidate of a container, inside this instance (no prefix is added). */
export function candidateName(name: string): string {
    return `${name}${CANDIDATE_SUFFIX}`;
}

/** Whether a name is the name of an update candidate. */
export function isCandidateName(name: string): boolean {
    return name.endsWith(CANDIDATE_SUFFIX);
}

/** The name without the candidate suffix. A name that is no candidate stays as it is. */
export function withoutCandidateSuffix(name: string): string {
    return isCandidateName(name) ? name.slice(0, -CANDIDATE_SUFFIX.length) : name;
}

/**
 * The docker name of the container of a sidecar: `<alias>-<sidecar>`, or `<alias>-<sidecar>-next`
 * for a candidate, with the prefix of the namespace.
 */
export function sidecarContainerName(alias: string, sidecar: string, candidate = false): string {
    const name = `${alias}-${sidecar}`;
    return dockerName(candidate ? candidateName(name) : name);
}

/** Every docker name the sidecar containers of an app can take, the candidates included. */
export function sidecarContainerNames(alias: string, sidecars: ReadonlyArray<{ name: string }> | undefined): Array<string> {
    return (sidecars ?? []).flatMap((sidecar) => [
        sidecarContainerName(alias, sidecar.name),
        sidecarContainerName(alias, sidecar.name, true),
    ]);
}

/** The docker name of the network an app shares with its sidecars, and nobody else. */
export function appNetworkName(alias: string): string {
    return dockerName(`herp-app-${alias}`);
}

/** The docker name of the volume behind a named volume of an app. */
export function appVolumeName(alias: string, volume: string): string {
    return dockerName(`herp-app-${alias}-${volume}`);
}
