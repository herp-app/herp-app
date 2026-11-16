/**
 * @file The names a managed app lives under on the docker host: its container, the update
 * candidate, its sidecars, the network it shares with them and its named volumes.
 *
 * One helper for all of them, so they can never drift apart. Later a namespace prefix per herp
 * instance can be added here (see the label `herp.instance` in ENHANCEMENT.md), and every flow
 * follows.
 */

/** The suffix of an update candidate. An alias may never end with it. */
export const CANDIDATE_SUFFIX = '-next';

/** The name of the update candidate of a container. */
export function candidateName(name: string): string {
    return `${name}${CANDIDATE_SUFFIX}`;
}

/** The container of a sidecar: `<alias>-<sidecar>`, or `<alias>-<sidecar>-next` for a candidate. */
export function sidecarContainerName(alias: string, sidecar: string, candidate = false): string {
    const name = `${alias}-${sidecar}`;
    return candidate ? candidateName(name) : name;
}

/** Every container name the sidecars of an app can take, the candidates included. */
export function sidecarContainerNames(alias: string, sidecars: ReadonlyArray<{ name: string }> | undefined): Array<string> {
    return (sidecars ?? []).flatMap((sidecar) => [
        sidecarContainerName(alias, sidecar.name),
        sidecarContainerName(alias, sidecar.name, true),
    ]);
}

/** The network an app shares with its sidecars, and nobody else. */
export function appNetworkName(alias: string): string {
    return `herp-app-${alias}`;
}

/** The docker volume behind a named volume of an app. */
export function appVolumeName(alias: string, volume: string): string {
    return `herp-app-${alias}-${volume}`;
}
