import type { IAppFile } from "herp-types/app";
import type { IAppLogLine } from "herp-types";
import type { ContainerInfo, ContainerSpec, IContainerLogsOptions, IContainerRuntime, IReadFilesOptions, RemoteDigest } from "../src/system/apps/runtime/ContainerRuntime.js";
import type { IContainerCloneOverrides } from "../src/system/apps/runtime/containerClone.js";
import { ContainerState } from "../src/system/apps/runtime/ContainerRuntime.js";
import { parseImageReference } from "../src/system/apps/runtime/image/imageReference.js";
import { logTimeToSeconds } from "../src/system/apps/runtime/demuxLogs.js";
import AppError from "../src/system/apps/AppError.js";

/**
 * @file The in-memory container runtime of the tests: containers, images with their files and ids,
 * and a fake registry, with every call recorded. A single file is read out of a packaged folder the
 * way docker names it, and a path can be set to fail the whole read. Each container can hold a log
 * that is read with tail and since like docker reads it. Networks are created and removed like in
 * docker: a container cannot join or run in a missing network, and a network in use cannot be
 * removed. Only the shared networks (the one of the api) are there from the start. A network keeps
 * the labels it was created with. A container keeps its labels and inspect reports them, and like in
 * docker two containers can not run under one name. {@link FakeContainerRuntime.resolveName} answers which running
 * containers a name reaches in a network, with the aliases of each network.
 */

/** A single file out of a packaged folder, named by its basename like docker names it. */
function fileInFolder(contents: Map<string, Array<IAppFile>> | undefined, path: string): Array<IAppFile> | undefined {
    for (const [folder, files] of contents ?? []) {
        if (!path.startsWith(`${folder}/`)) {
            continue;
        }
        const relative = path.slice(folder.length + 1);
        const file = files.find((entry) => entry.name === relative);
        if (file) {
            return [{ ...file, name: relative.split('/').pop() ?? relative }];
        }
    }
    return undefined;
}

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

    /** The image id each reference points at, what inspect reports as `imageId`. Unset means the
     *  reference itself, so files packaged under the reference stay readable by the id. */
    public readonly imageIds = new Map<string, string>();

    /** Contents of an image, keyed `<image>` → `<absolute path>` → files below it. */
    public readonly imageFiles = new Map<string, Map<string, Array<IAppFile>>>();

    /** Paths whose read fails the whole batch, like a path over the size limit does in docker. */
    public readonly failingPaths = new Map<string, Error>();

    public async readFiles(image: string, paths: Array<string>, options?: IReadFilesOptions): Promise<Map<string, Array<IAppFile>>> {
        const contents = this.imageFiles.get(image);
        const found = new Map<string, Array<IAppFile>>();
        this.calls.push({ op: "readFiles", arg: image });

        for (const path of paths) {
            const failure = this.failingPaths.get(path);
            if (failure) {
                throw failure;
            }
            const files = contents?.get(path) ?? fileInFolder(contents, path);
            if (files) {
                found.set(path, options?.only ? files.filter((file) => options.only?.(file.name)) : files);
            }
        }
        return found;
    }

    /** The image id a reference points at: set in imageIds, else the reference itself when its files are here. */
    public async imageId(image: string): Promise<string | undefined> {
        return this.imageIds.get(image) ?? (this.imageFiles.has(image) ? image : undefined);
    }

    /** The networks the core created, by name. The shared network of the api is not in here. */
    public readonly networks = new Set<string>();

    /** Networks that exist without the core creating them, like the one the api shares with the apps. */
    public readonly sharedNetworks = new Set<string>(["herp"]);

    /** The labels each network was created with, by name. A network without labels has no entry. */
    public readonly networkLabels = new Map<string, Record<string, string>>();

    public async ensureNetwork(name: string, labels?: Record<string, string>): Promise<void> {
        if (!this.networks.has(name) && labels && Object.keys(labels).length) {
            this.networkLabels.set(name, { ...labels });
        }
        this.networks.add(name);
        this.calls.push({ op: "ensureNetwork", arg: name });
    }

    public async removeNetwork(name: string): Promise<void> {
        this.calls.push({ op: "removeNetwork", arg: name });
        const inUse = [...this._containers.values()].some((container) =>
            container.spec.network === name || (container.spec.extraNetworks ?? []).some((entry) => entry.network === name));
        if (inUse) {
            throw new AppError("runtimeError", `Could not remove the network ${name}: it has active endpoints`);
        }
        this.networks.delete(name);
        this.networkLabels.delete(name);
    }

    /**
     * The names of the running containers that answer to `name` in `network`, like the name lookup
     * of docker. A container answers to its name and the aliases of its main network there, and to
     * its name and the aliases of an extra network in that network. A stopped container answers to
     * nothing.
     */
    public resolveName(network: string, name: string): Array<string> {
        const found: Array<string> = [];
        for (const container of this._containers.values()) {
            if (container.state !== ContainerState.Running) {
                continue;
            }
            const { spec } = container;
            const names: Array<string> = [];
            if (spec.network === network) {
                names.push(spec.name, ...(spec.aliases ?? []));
            }
            for (const entry of spec.extraNetworks ?? []) {
                if (entry.network === network) {
                    names.push(spec.name, ...(entry.aliases ?? []));
                }
            }
            if (names.includes(name)) {
                found.push(spec.name);
            }
        }
        return found;
    }

    public async run(spec: ContainerSpec): Promise<ContainerInfo> {
        const known = (network: string) => this.networks.has(network) || this.sharedNetworks.has(network);
        const missing = [spec.network, ...(spec.extraNetworks ?? []).map((entry) => entry.network)]
            .find((network): network is string => network !== undefined && !known(network));
        if (missing) {
            throw new AppError("runtimeError", `Could not run ${spec.image}: network ${missing} not found`);
        }
        // Like docker, two containers can not have one name.
        if ([...this._containers.values()].some((container) => container.spec.name === spec.name)) {
            throw new AppError("runtimeError", `Could not run ${spec.image}: Conflict. The container name "/${spec.name}" is already in use`);
        }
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

        if ([...this._containers.values()].some((container) => container.spec.name === overrides.name)) {
            throw new AppError("runtimeError", `Could not run ${overrides.image} derived from ${sourceContainerId}: Conflict. The container name "/${overrides.name}" is already in use`);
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
            ...(overrides.labels && Object.keys(overrides.labels).length ? { labels: { ...overrides.labels } } : {}),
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

    /** The log of each container, by container id, oldest line first. Unset means an empty log. */
    public readonly containerLogs = new Map<string, Array<IAppLogLine>>();

    /** The log of a container like docker reads it: since includes its own time, then the tail. */
    public async logs(containerId: string, options: IContainerLogsOptions = {}): Promise<Array<IAppLogLine>> {
        const resolved = this._resolve(containerId);
        if (!resolved) {
            throw new AppError("runtimeError", `Could not read logs of ${containerId}: no such container`);
        }
        const { since, tail } = options;
        const lines = (this.containerLogs.get(resolved.id) ?? [])
            .filter((entry) => since === undefined || (logTimeToSeconds(entry.time) ?? -1) >= since);
        return tail === undefined ? lines : lines.slice(-tail);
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
            imageId: this.imageIds.get(resolved.container.spec.image) ?? resolved.container.spec.image,
            ...(resolved.container.spec.labels ? { labels: { ...resolved.container.spec.labels } } : {}),
        };
    }
}
