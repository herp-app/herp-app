import type { IAppFile } from "herp-types/app";
import type { ContainerInfo, ContainerSpec, IContainerRuntime, RemoteDigest } from "./ContainerRuntime.js";
import type { IContainerCloneOverrides } from "./containerClone.js";
import { ContainerState } from "./ContainerRuntime.js";
import { parseImageReference } from "./imageReference.js";
import AppError from "../AppError.js";

interface FakeContainer {
    spec: ContainerSpec;
    state: ContainerState;
    address?: string;
    /** The command a derived container was started with — what the core-update swap overrides. */
    command?: Array<string>;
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

    /** Like docker, a container is addressable by id or by name. */
    private _resolve(handle: string): { id: string; container: FakeContainer } | undefined {
        const byId = this._containers.get(handle);
        if (byId) {
            return { id: handle, container: byId };
        }
        const entry = [...this._containers.entries()].find(([, container]) => container.spec.name === handle);
        return entry ? { id: entry[0], container: entry[1] } : undefined;
    }

    private _require(handle: string): FakeContainer {
        const resolved = this._resolve(handle);
        if (!resolved) {
            throw new AppError("runtimeError", `No such container: ${handle}`);
        }
        return resolved.container;
    }

    public async pull(image: string): Promise<void> {
        this.pulled.push(image);
        // What a pull brings is what the registry holds right now.
        const remote = this.registry.get(image);
        if (remote?.kind === "found") {
            const { registry, repository } = parseImageReference(image);
            this.repoDigests.set(image, [`${registry}/${repository}@${remote.digest}`]);
        }
    }

    /** What each reference's tag points at in the fake registry. Unset means the registry gives no
     *  answer — which is why a spec that never sets it sees every sweep pull. */
    public readonly registry = new Map<string, RemoteDigest>();
    /** Docker's `RepoDigests` per image, as this host holds it. */
    public readonly repoDigests = new Map<string, Array<string>>();
    /** Every reference asked of the registry, in order. */
    public readonly digestChecks: Array<string> = [];

    public async localDigests(image: string): Promise<Array<string>> {
        return this.repoDigests.get(image) ?? [];
    }

    public async remoteDigest(image: string): Promise<RemoteDigest> {
        this.digestChecks.push(image);
        return this.registry.get(image) ?? { kind: "unknown", reason: "the fake registry knows nothing about this image" };
    }

    /** What an image reports as its WORKDIR; set per image to exercise the derived mount path. */
    public readonly workingDirectories = new Map<string, string>();

    public async workingDirectory(image: string): Promise<string | undefined> {
        return this.workingDirectories.get(image);
    }

    /** Contents of an image, keyed `<image>` → `<absolute path>` → files below it. */
    public readonly imageFiles = new Map<string, Map<string, Array<IAppFile>>>();

    public async readFiles(image: string, paths: Array<string>): Promise<Map<string, Array<IAppFile>>> {
        const contents = this.imageFiles.get(image);
        const found = new Map<string, Array<IAppFile>>();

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

    /** Derive a container from an existing one, the way the docker runtime does via inspect —
     *  the fake merges specs instead, which is what the pipeline tests need to assert on. */
    public async runFrom(sourceContainerId: string, overrides: IContainerCloneOverrides): Promise<ContainerInfo> {
        const source = this._resolve(sourceContainerId)?.container;
        if (!source) {
            throw new AppError("runtimeError", `No such container: ${sourceContainerId}`);
        }

        this._counter += 1;
        const containerId = `fake-container-${this._counter}`;
        const spec: ContainerSpec = {
            image: overrides.image,
            name: overrides.name,
            network: source.spec.network,
            env: { ...source.spec.env, ...overrides.env },
            ports: overrides.assumeIdentity ? source.spec.ports : undefined,
            configMount: source.spec.configMount,
        };
        this._containers.set(containerId, { spec, state: ContainerState.Running, address: overrides.name, command: overrides.command });
        this.calls.push({ op: "runFrom", arg: `${sourceContainerId}->${overrides.name}` });
        return { containerId, state: ContainerState.Running, address: overrides.name, image: overrides.image };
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
        const resolved = this._resolve(containerId);
        if (!resolved) {
            throw new AppError("runtimeError", `No such container: ${containerId}`);
        }
        this._containers.delete(resolved.id);
        this.calls.push({ op: "remove", arg: containerId });
    }

    public async inspect(containerId: string): Promise<ContainerInfo> {
        const resolved = this._resolve(containerId);
        if (!resolved) {
            throw new AppError("runtimeError", `No such container: ${containerId}`);
        }
        return {
            containerId: resolved.id,
            state: resolved.container.state,
            address: resolved.container.address,
            image: resolved.container.spec.image,
        };
    }
}
