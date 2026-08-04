import type { IServiceFile } from "herp-types/service";
import type { ContainerInfo, ContainerSpec, IContainerRuntime } from "./ContainerRuntime.js";
import { ContainerState } from "./ContainerRuntime.js";
import ServiceError from "../ServiceError.js";

interface FakeContainer {
    spec: ContainerSpec;
    state: ContainerState;
    address?: string;
}

/**
 * In-memory container runtime for tests (and container-less dev). It models a minimal lifecycle
 * state machine and records the images pulled and the operations invoked, so integration tests can
 * assert what the core asked the runtime to do without a Docker daemon.
 */
export default class FakeContainerRuntime implements IContainerRuntime {
    public readonly available = true;

    /** Images passed to {@link pull}, in order. */
    public readonly pulled: Array<string> = [];
    /** Every mutating call, in order — for assertions. */
    public readonly calls: Array<{ op: string; arg: string }> = [];

    private readonly _containers = new Map<string, FakeContainer>();
    private _counter = 0;

    public getContainer(containerId: string): FakeContainer | undefined {
        return this._containers.get(containerId);
    }

    private _require(containerId: string): FakeContainer {
        const container = this._containers.get(containerId);
        if (!container) {
            throw new ServiceError("runtimeError", `No such container: ${containerId}`);
        }
        return container;
    }

    public async pull(image: string): Promise<void> {
        this.pulled.push(image);
    }

    /** What an image reports as its WORKDIR; set per image to exercise the derived mount path. */
    public readonly workingDirectories = new Map<string, string>();

    public async workingDirectory(image: string): Promise<string | undefined> {
        return this.workingDirectories.get(image);
    }

    /** Contents of an image, keyed `<image>` → `<absolute path>` → files below it. */
    public readonly imageFiles = new Map<string, Map<string, Array<IServiceFile>>>();

    public async readFiles(image: string, paths: Array<string>): Promise<Map<string, Array<IServiceFile>>> {
        const contents = this.imageFiles.get(image);
        const found = new Map<string, Array<IServiceFile>>();

        for (const path of paths) {
            const files = contents?.get(path);
            if (files) {
                found.set(path, files);
            }
        }
        this.calls.push({ op: "readFiles", arg: image });
        return found;
    }

    public async run(spec: ContainerSpec): Promise<ContainerInfo> {
        this._counter += 1;
        const containerId = `fake-container-${this._counter}`;
        this._containers.set(containerId, { spec, state: ContainerState.Running, address: spec.name });
        this.calls.push({ op: "run", arg: containerId });
        return { containerId, state: ContainerState.Running, address: spec.name };
    }

    public async start(containerId: string): Promise<void> {
        this._require(containerId).state = ContainerState.Running;
        this.calls.push({ op: "start", arg: containerId });
    }

    public async stop(containerId: string): Promise<void> {
        this._require(containerId).state = ContainerState.Exited;
        this.calls.push({ op: "stop", arg: containerId });
    }

    public async restart(containerId: string): Promise<void> {
        this._require(containerId).state = ContainerState.Running;
        this.calls.push({ op: "restart", arg: containerId });
    }

    public async remove(containerId: string): Promise<void> {
        this._require(containerId);
        this._containers.delete(containerId);
        this.calls.push({ op: "remove", arg: containerId });
    }

    public async inspect(containerId: string): Promise<ContainerInfo> {
        const container = this._require(containerId);
        return { containerId, state: container.state, address: container.address };
    }
}
