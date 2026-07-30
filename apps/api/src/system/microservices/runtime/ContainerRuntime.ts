/**
 * @file Container runtime abstraction for core-managed service containers.
 *
 * The core manages a service's Docker container (pull/run/start/stop/restart) without the operator
 * ever touching a compose file. This interface is the seam: {@link DockerContainerRuntime} drives a
 * real daemon over the socket, {@link NoneContainerRuntime} is the default off-switch (services then
 * work only via self-registration, exactly as before this feature), and {@link FakeContainerRuntime}
 * backs the tests. Everything above this layer (MicroserviceService, routes, UI) is runtime-agnostic.
 */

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
    /** Create and start a container from a spec, returning its id + observed state. */
    run(spec: ContainerSpec): Promise<ContainerInfo>;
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
