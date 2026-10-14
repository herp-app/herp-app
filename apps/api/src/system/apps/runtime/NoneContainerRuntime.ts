import type { IAppFile } from "herp-types/app";
import type { ContainerInfo, ContainerSpec, IContainerRuntime, RemoteDigest } from "./ContainerRuntime.js";
import type { IContainerCloneOverrides } from "./containerClone.js";
import AppError from "../AppError.js";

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

    public async remoteDigest(_image: string): Promise<RemoteDigest> {
        return this._disabled();
    }

    public async readFiles(_image: string, _paths: Array<string>): Promise<Map<string, Array<IAppFile>>> {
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
}
