import type Docker from "dockerode";

/**
 * @file Deriving a new container from an existing one's inspect answer.
 *
 * The core self-update needs "a container like that one, but…" twice: the candidate (the new
 * image, same env/mounts/network, a temporary identity) and the updater's replacement (the new
 * image under the old container's full identity). Inspect-and-derive is what makes both safe
 * under Docker-out-of-Docker: the inspect reports host paths and networks as the daemon sees
 * them, so nothing has to be re-guessed from the api's own filesystem namespace.
 *
 * Pure on purpose — the same function serves the runtime (which starts the candidate) and the
 * standalone updater (which replaces the core), and being pure is what makes it testable without
 * a daemon.
 */

export interface IContainerCloneOverrides {
    /** The image the clone runs — the point of the exercise. */
    image: string;
    /** The clone's container name. */
    name: string;
    /** Environment entries added on top of the source's (same key overrides). */
    env?: Record<string, string>;
    /** Command override. Left unset, the NEW image's own CMD/ENTRYPOINT applies — deliberately
     *  not the source container's effective Cmd, which would pin the old image's start command
     *  (e.g. a dropped `forever`) onto the new image forever. */
    command?: Array<string>;
    /** Extra binds (`host:container`), e.g. the docker socket for the updater. */
    binds?: Array<string>;
    /** Restart policy for the clone; unset keeps the source's. */
    restartPolicy?: "unless-stopped" | "no";
    /** Labels of the clone itself, like the one that names the herp instance. They go on top of
     *  the labels an identity-assuming clone takes over from the source. */
    labels?: Record<string, string>;
    /**
     * Whether the clone BECOMES the source: labels (compose association!), network aliases and
     * published ports travel only then. A sibling (candidate, updater) must never take them —
     * an alias would steal the core's DNS name mid-run, a published port would collide, and a
     * compose label would make `up -d` treat the sibling as an app duplicate.
     */
    assumeIdentity?: boolean;
}

/** Merge docker's `KEY=value` env list with override entries; same key, override wins. */
function mergeEnv(source: Array<string> | undefined, overrides: Record<string, string> | undefined): Array<string> | undefined {
    if (!overrides || Object.keys(overrides).length === 0) {
        return source;
    }
    const merged = new Map<string, string>();
    for (const entry of source ?? []) {
        const separator = entry.indexOf("=");
        if (separator > 0) {
            merged.set(entry.slice(0, separator), entry.slice(separator + 1));
        }
    }
    for (const [key, value] of Object.entries(overrides)) {
        merged.set(key, value);
    }
    return [...merged.entries()].map(([key, value]) => `${key}=${value}`);
}

/** The container-side path of a bind (`source:target[:options]`) — the mount point docker keys on. */
function bindTarget(bind: string): string {
    const parts = bind.split(":");
    return parts.length >= 2 ? parts[1] : bind;
}

/**
 * The source's binds plus the extra ones, one entry per mount point.
 *
 * Docker rejects a create that names the same container path twice ("Duplicate mount point"), and
 * the extras genuinely collide: the core mounts the docker socket itself, so the updater derived
 * from it asks for a socket that is already inherited. The later entry wins, which also lets an
 * override REPLACE an inherited bind. Mount points already covered by the copied `Mounts` are left
 * to those — same collision, other API.
 */
function mergeBinds(
    source: Array<string> | undefined,
    extra: Array<string> | undefined,
    mounts: ReadonlyArray<{ Target?: string }> | undefined,
): Array<string> {
    const takenByMounts = new Set((mounts ?? []).map((mount) => mount.Target).filter(Boolean));
    const byTarget = new Map<string, string>();
    for (const bind of [...(source ?? []), ...(extra ?? [])]) {
        const target = bindTarget(bind);
        if (takenByMounts.has(target)) {
            continue;
        }
        byTarget.set(target, bind);
    }
    return [...byTarget.values()];
}

/** The network a container is attached to, when it is a named one aliases can live on. */
export function userNetworkOf(source: Docker.ContainerInspectInfo): string | undefined {
    const mode = source.HostConfig?.NetworkMode;
    if (!mode || mode === "default" || mode === "bridge" || mode === "host" || mode === "none" || mode.startsWith("container:")) {
        return undefined;
    }
    return mode;
}

/**
 * Every user-defined network the source sits on, with the aliases the clone should carry on each.
 *
 * A single container can be attached to several networks — herp's own core is on the internal DB
 * network (to reach mongodb/meilisearch), the app-proxy network that carries its `herp-api` alias
 * (how the update candidate reports back), and possibly an ingress network. `createContainer`
 * attaches only one network, so the runtime connects the rest after create; without this a
 * candidate lands on a single network and can neither resolve `mongodb` nor `herp-api`. Sibling
 * clones (candidate, updater before the swap) carry only their own name on each network; an
 * identity-assuming replacement carries the source's own aliases per network so it truly becomes
 * the core.
 */
export function deriveNetworkAttachments(
    source: Docker.ContainerInspectInfo,
    overrides: IContainerCloneOverrides,
): Array<{ network: string; aliases: Array<string> }> {
    const assume = overrides.assumeIdentity === true;
    const shortId = source.Id?.slice(0, 12);
    const attachments: Array<{ network: string; aliases: Array<string> }> = [];
    for (const [name, endpoint] of Object.entries(source.NetworkSettings?.Networks ?? {})) {
        if (name === "bridge" || name === "host" || name === "none") {
            continue;
        }
        const sourceAliases = (endpoint?.Aliases ?? []).filter((alias) => alias !== shortId);
        attachments.push({
            network: name,
            aliases: assume ? [...new Set([...sourceAliases, overrides.name])] : [overrides.name],
        });
    }
    return attachments;
}

/**
 * Build the create options for a container derived from `source`.
 *
 * What always travels: env (merged), binds/mounts (one entry per mount point), network mode,
 * extra hosts, log config. What
 * only travels with `assumeIdentity`: labels, published ports, network aliases. Labels given in
 * the overrides are always set. The hostname is
 * never copied — a fresh container gets its short id, which is what the core's self-detection
 * inspects by.
 */
export function deriveCreateOptions(source: Docker.ContainerInspectInfo, overrides: IContainerCloneOverrides): Docker.ContainerCreateOptions {
    const assume = overrides.assumeIdentity === true;
    const network = userNetworkOf(source);

    // The source's aliases minus docker's auto-added short-id alias — plus the clone's own name.
    const sourceAliases = network
        ? (source.NetworkSettings?.Networks?.[network]?.Aliases ?? []).filter((alias) => alias !== source.Id?.slice(0, 12))
        : [];
    const aliases = assume ? [...new Set([...sourceAliases, overrides.name])] : [overrides.name];
    const labels = { ...(assume ? source.Config?.Labels : undefined), ...overrides.labels };

    return {
        Image: overrides.image,
        name: overrides.name,
        Env: mergeEnv(source.Config?.Env, overrides.env),
        ...(overrides.command ? { Cmd: overrides.command } : {}),
        ...(Object.keys(labels).length ? { Labels: labels } : {}),
        ...(assume && source.Config?.ExposedPorts ? { ExposedPorts: source.Config.ExposedPorts } : {}),
        HostConfig: {
            NetworkMode: source.HostConfig?.NetworkMode,
            Binds: mergeBinds(source.HostConfig?.Binds, overrides.binds, source.HostConfig?.Mounts),
            ...(source.HostConfig?.Mounts?.length ? { Mounts: source.HostConfig.Mounts } : {}),
            ...(assume && source.HostConfig?.PortBindings ? { PortBindings: source.HostConfig.PortBindings } : {}),
            RestartPolicy: overrides.restartPolicy
                ? { Name: overrides.restartPolicy }
                : source.HostConfig?.RestartPolicy,
            ...(source.HostConfig?.ExtraHosts?.length ? { ExtraHosts: source.HostConfig.ExtraHosts } : {}),
            ...(source.HostConfig?.LogConfig ? { LogConfig: source.HostConfig.LogConfig } : {}),
        },
        ...(network
            ? { NetworkingConfig: { EndpointsConfig: { [network]: { Aliases: aliases } } } }
            : {}),
    };
}
