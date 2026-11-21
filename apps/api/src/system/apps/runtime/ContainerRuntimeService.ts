import type { IContainerRuntime } from "./ContainerRuntime.js";
import type { IContainerRuntimeConfiguration } from "../../../serverconfig/index.js";
import { getContainerRuntimeConfig } from "../../../serverconfig/index.js";
import DockerContainerRuntime from "./DockerContainerRuntime.js";
import NoneContainerRuntime from "./NoneContainerRuntime.js";

/**
 * @file Gives access to the container runtime the server is configured with: docker, or none.
 * Every flow asks this service for the runtime, so tests can put a fake one in its place.
 */

/** Build the runtime an operator configured. `none` (default) yields the off-switch. */
export function createContainerRuntime(config: IContainerRuntimeConfiguration): IContainerRuntime {
    if (config.provider === "docker") {
        return new DockerContainerRuntime({ socketPath: config.socketPath, network: config.network });
    }
    return new NoneContainerRuntime();
}

/**
 * Singleton access to the configured container runtime. Built lazily from server config on first
 * use; the api never blocks boot on Docker. Tests inject a {@link FakeContainerRuntime} via
 * {@link setRuntime}.
 */
export default class ContainerRuntimeService {
    private static instance: ContainerRuntimeService;

    private _runtime?: IContainerRuntime;
    private _hostReachable?: boolean;

    public static getInstance(): ContainerRuntimeService {
        if (!ContainerRuntimeService.instance) {
            ContainerRuntimeService.instance = new ContainerRuntimeService();
        }
        return ContainerRuntimeService.instance;
    }

    public get runtime(): IContainerRuntime {
        if (!this._runtime) {
            this._runtime = createContainerRuntime(getContainerRuntimeConfig());
        }
        return this._runtime;
    }

    /** Whether the api runs off the docker network and needs managed containers published to the
     *  host (dev). Reads config unless overridden for tests. */
    public get hostReachable(): boolean {
        if (this._hostReachable !== undefined) {
            return this._hostReachable;
        }
        return getContainerRuntimeConfig().hostReachable === true;
    }

    /** Test/override seam — inject a runtime (e.g. FakeContainerRuntime) or reset the cache. */
    public setRuntime(runtime: IContainerRuntime | undefined): void {
        this._runtime = runtime;
    }

    /** Test/override seam — force the host-reachable (dev) mode, or reset to config. */
    public setHostReachable(value: boolean | undefined): void {
        this._hostReachable = value;
    }
}
