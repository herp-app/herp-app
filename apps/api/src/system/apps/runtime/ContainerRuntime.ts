/**
 * @file Container runtime abstraction for core-managed app containers.
 *
 * The core manages an app's Docker container (pull/run/start/stop/restart) without the operator
 * ever touching a compose file. This interface is the seam: {@link DockerContainerRuntime} drives a
 * real daemon over the socket, {@link NoneContainerRuntime} is the default off-switch (apps then
 * work only via self-registration, exactly as before this feature), and {@link FakeContainerRuntime}
 * backs the tests. Everything above this layer (AppService, routes, UI) is runtime-agnostic.
 */

import type { IAppFile } from "herp-types/app";
import type { IContainerCloneOverrides } from "./containerClone.js";

/** Lifecycle state of a container, normalized across runtimes. Values are the plain strings a
 *  container reports (and that persist as `containerStatus`); a string enum keeps this consistent
 *  with the core's enum convention while `Object.values(ContainerState)` stays available for
 *  validating an external runtime's status string. */
export enum ContainerState {
    Created = "created",
    Running = "running",
    Paused = "paused",
    Restarting = "restarting",
    Exited = "exited",
    Dead = "dead",
    Unknown = "unknown",
}

/** Declarative description of a container to run — the core builds this from a managed app. */
export interface ContainerSpec {
    /** Image reference incl. tag or digest, e.g. `ghcr.io/acme/shipping:1.2.0`. */
    image: string;
    /** Container name and network alias other containers (incl. the api) resolve it by. */
    name: string;
    /** User-defined docker network to attach to (shared with the api container). */
    network?: string;
    /** Environment injected into the container — identity + the reachable address the app
     *  self-registers with, so no manual host entry is needed. */
    env?: Record<string, string>;
    /** Published host→container port mappings. Reaching the app *from herp* never needs one — that
     *  runs over the shared network — so these are the two other cases: dev inspection, and an app
     *  whose manifest asks to be reachable from outside and whose operator agreed to a mapping.
     *  `bindAddress` picks the host interface (absent: all of them), which is how one app ends up
     *  on the internal network and another on the outward-facing one. */
    ports?: Array<{ host: number; container: number; bindAddress?: string; protocol?: 'tcp' | 'udp' }>;
    /** Bind-mount a host directory holding the app's persistent config (credentials) into the
     *  container, so it survives container recreation and stays editable / backup-able as files. */
    configMount?: { hostPath: string; containerPath: string };
}

/** Observed runtime facts about a container. */
export interface ContainerInfo {
    /** Runtime-assigned container id. */
    containerId: string;
    /** Normalized lifecycle state. */
    state: ContainerState;
    /** Network-internal address other containers reach it by (name/alias); undefined until known. */
    address?: string;
    /** The image reference the container was created from (tag preserved, not the digest) —
     *  what the core's self-detection follows for its own updates; undefined until known. */
    image?: string;
}

/** What a registry says a reference points at right now — see {@link IContainerRuntime.remoteDigest}. */
export type RemoteDigest =
    /** The tag's manifest digest; `remaining` is the pull allowance the registry reports for this
     *  host, when it reports one (Docker Hub). */
    | { kind: "found"; digest: string; remaining?: number }
    /** No such tag or repository. */
    | { kind: "notFound" }
    /** 401/403 — the repository is private or gone, out of reach of an anonymous pull. */
    | { kind: "denied"; status: number }
    /** 429. */
    | { kind: "rateLimited" }
    /** No answer — unreachable, untrusted certificate, timeout, unexpected status, no digest header. */
    | { kind: "unknown"; reason: string };

/**
 * The lifecycle operations the core needs to manage an app container. Implementations must be
 * safe to call in any state the UI can reach; callers guard on `available` before offering actions.
 */
export interface IContainerRuntime {
    /** Whether this runtime can actually manage containers (socket reachable / provider !== none). */
    readonly available: boolean;
    /** Pull an image so a subsequent {@link run} starts without a cold fetch. */
    pull(image: string): Promise<void>;
    /**
     * The registry digests this host holds `image` under — Docker's `RepoDigests`:
     * `<repository>@<digest>` in familiar form, one per repository the local copy came from.
     *
     * Empty when the image is not here, or never came from a registry (built or loaded locally).
     * Local only; never contacts a registry.
     */
    localDigests(image: string): Promise<Array<string>>;
    /**
     * What the tag points at in its registry right now, asked anonymously with one manifest HEAD.
     * Docker Hub does not count a HEAD as a pull, unlike the GET that a pull or the daemon's
     * distribution inspect makes.
     *
     * Resolves for every registry answer, `unknown` included. Only a runtime that manages no
     * containers rejects.
     */
    remoteDigest(image: string): Promise<RemoteDigest>;
    /**
     * The image's `WORKDIR` — where an app keeps its manifest, the folders it names and the
     * config folder it writes to. Reading it off the image is what lets the core find those without
     * the app having to declare them twice. `undefined` when the image sets none, or when the
     * runtime cannot say.
     */
    workingDirectory(image: string): Promise<string | undefined>;
    /**
     * Read files out of an image **without running it**.
     *
     * This is what lets an operator see what an app would install before a line of its code has
     * executed. Each requested path may be a file or a directory; the answer holds an entry per path
     * that exists, with names relative to it, and simply omits the ones that do not.
     *
     * Implementations must not start the image, and must treat its contents as hostile — an image is
     * whatever someone put in a registry.
     */
    readFiles(image: string, paths: Array<string>): Promise<Map<string, Array<IAppFile>>>;
    /** Create and start a container from a spec, returning its id + observed state. */
    run(spec: ContainerSpec): Promise<ContainerInfo>;
    /**
     * Create and start a container derived from an existing one — same env, mounts and network,
     * with the given overrides applied (see {@link IContainerCloneOverrides}).
     *
     * What the core self-update runs its candidate with: the candidate must reach the same
     * database with the same configuration the core has, and the core's own container is the one
     * honest source of that — under Docker-out-of-Docker its inspect reports host paths as the
     * daemon sees them, which no path built from the api's own filesystem could.
     */
    runFrom(sourceContainerId: string, overrides: IContainerCloneOverrides): Promise<ContainerInfo>;
    /** Start a stopped container. */
    start(containerId: string): Promise<void>;
    /** Stop a running container. */
    stop(containerId: string): Promise<void>;
    /** Restart a container (replaces the SDK process-exit self-restart for managed apps). */
    restart(containerId: string): Promise<void>;
    /** Remove a container (force). */
    remove(containerId: string): Promise<void>;
    /** Inspect a container's current state + address. */
    inspect(containerId: string): Promise<ContainerInfo>;
}
