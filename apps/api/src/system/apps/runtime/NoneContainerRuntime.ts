import type { IAppFile } from "herp-types/app";
import type { IAppLogLine } from "herp-types";
import type { ContainerInfo, ContainerSpec, IContainerLogsOptions, IContainerRuntime, IReadFilesOptions, RemoteDigest } from "./ContainerRuntime.js";
import type { IContainerCloneOverrides } from "./containerClone.js";
import AppError from "../AppError.js";

/**
 * @file The container runtime that manages no containers. Questions about an image get an empty
 * answer, every operation fails with runtimeUnavailable, reading a container log and creating or
 * removing a network too.
 */

/**
 * The default runtime when container management is disabled (`containerRuntime.provider = "none"`).
 * It reports `available = false` so callers never offer managed actions, and every operation throws
 * a clear error if invoked anyway. With this runtime an app works exactly as before the feature
 * existed: purely via self-registration, no container lifecycle.
 */
export default class NoneContainerRuntime implements IContainerRuntime {
    public readonly available = false;

    private _disabled(): never {
        throw new AppError(
            "runtimeUnavailable",
            "Container management is disabled. Set containerRuntime.provider to \"docker\" to manage app containers.",
        );
    }

    public async pull(_image: string): Promise<void> {
        this._disabled();
    }

    /** Asking about an image is harmless — there is nothing to run it with, and no answer to give. */
    public async workingDirectory(_image: string): Promise<string | undefined> {
        return undefined;
    }

    /** Asking about an image is harmless — there is nothing to run it with, and no answer to give. */
    public async localDigests(_image: string): Promise<Array<string>> {
        return [];
    }

    /** Asking about an image is harmless. There is nothing to run it with, and no answer to give. */
    public async imageId(_image: string): Promise<string | undefined> {
        return undefined;
    }

    public async remoteDigest(_image: string): Promise<RemoteDigest> {
        return this._disabled();
    }

    public async readFiles(_image: string, _paths: Array<string>, _options?: IReadFilesOptions): Promise<Map<string, Array<IAppFile>>> {
        return this._disabled();
    }

    public async run(_spec: ContainerSpec): Promise<ContainerInfo> {
        return this._disabled();
    }

    public async runFrom(_sourceContainerId: string, _overrides: IContainerCloneOverrides): Promise<ContainerInfo> {
        return this._disabled();
    }

    public async start(_containerId: string): Promise<void> {
        this._disabled();
    }

    public async stop(_containerId: string): Promise<void> {
        this._disabled();
    }

    public async restart(_containerId: string): Promise<void> {
        this._disabled();
    }

    public async remove(_containerId: string): Promise<void> {
        this._disabled();
    }

    public async inspect(_containerId: string): Promise<ContainerInfo> {
        return this._disabled();
    }

    public async logs(_containerId: string, _options?: IContainerLogsOptions): Promise<Array<IAppLogLine>> {
        return this._disabled();
    }

    public async ensureNetwork(_name: string, _labels?: Record<string, string>): Promise<void> {
        this._disabled();
    }

    public async removeNetwork(_name: string): Promise<void> {
        this._disabled();
    }
}
