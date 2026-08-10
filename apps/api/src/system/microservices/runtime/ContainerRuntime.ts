/**
 * @file Container runtime abstraction for core-managed service containers.
 *
 * The core manages a service's Docker container (pull/run/start/stop/restart) without the operator
 * ever touching a compose file. This interface is the seam: {@link DockerContainerRuntime} drives a
 * real daemon over the socket, {@link NoneContainerRuntime} is the default off-switch (services then
 * work only via self-registration, exactly as before this feature), and {@link FakeContainerRuntime}
 * backs the tests. Everything above this layer (MicroserviceService, routes, UI) is runtime-agnostic.
 */

import type { IServiceFile } from "herp-types/service";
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

/** Declarative description of a container to run — the core builds this from a managed service. */
export interface ContainerSpec {
    /** Image reference incl. tag or digest, e.g. `ghcr.io/acme/shipping:1.2.0`. */
    image: string;
    /** Container name and network alias other containers (incl. the api) resolve it by. */
    name: string;
    /** User-defined docker network to attach to (shared with the api container). */
    network?: string;
    /** Environment injected into the container — identity + the reachable address the service
     *  self-registers with, so no manual host entry is needed. */
    env?: Record<string, string>;
    /** Optional published host→container port mappings (dev/inspection); managed reachability is
     *  network-internal and does not require publishing. */
    ports?: Array<{ host: number; container: number }>;
    /** Bind-mount a host directory holding the service's persistent config (credentials) into the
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

/**
 * The lifecycle operations the core needs to manage a service container. Implementations must be
 * safe to call in any state the UI can reach; callers guard on `available` before offering actions.
 */
export interface IContainerRuntime {
    /** Whether this runtime can actually manage containers (socket reachable / provider !== none). */
    readonly available: boolean;
    /** Pull an image so a subsequent {@link run} starts without a cold fetch. */
    pull(image: string): Promise<void>;
    /**
     * The image's `WORKDIR` — where a service keeps its manifest, the folders it names and the
     * config folder it writes to. Reading it off the image is what lets the core find those without
     * the service having to declare them twice. `undefined` when the image sets none, or when the
     * runtime cannot say.
     */
    workingDirectory(image: string): Promise<string | undefined>;
    /**
     * Read files out of an image **without running it**.
     *
     * This is what lets an operator see what a service would install before a line of its code has
     * executed. Each requested path may be a file or a directory; the answer holds an entry per path
     * that exists, with names relative to it, and simply omits the ones that do not.
     *
     * Implementations must not start the image, and must treat its contents as hostile — an image is
     * whatever someone put in a registry.
     */
    readFiles(image: string, paths: Array<string>): Promise<Map<string, Array<IServiceFile>>>;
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
    /** Restart a container (replaces the SDK process-exit self-restart for managed services). */
    restart(containerId: string): Promise<void>;
    /** Remove a container (force). */
    remove(containerId: string): Promise<void>;
    /** Inspect a container's current state + address. */
    inspect(containerId: string): Promise<ContainerInfo>;
}
