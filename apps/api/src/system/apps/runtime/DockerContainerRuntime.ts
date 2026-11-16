import Docker from "dockerode";
import type { IAppFile } from "herp-types/app";
import type { IAppLogLine } from "herp-types";
import type { ContainerInfo, ContainerSpec, IContainerLogsOptions, IContainerRuntime, IReadFilesOptions, RemoteDigest } from "./ContainerRuntime.js";
import { ContainerState } from "./ContainerRuntime.js";
import AppError from "../AppError.js";
import { readImageArchive } from "./readImageArchive.js";
import type { IContainerCloneOverrides } from "./containerClone.js";
import { deriveCreateOptions } from "./containerClone.js";
import { connectExtraNetworks, connectSpecNetworks, ensureDockerNetwork, removeDockerNetwork } from "./containerNetworks.js";
import type { IImageReference } from "./imageReference.js";
import { parseImageReference } from "./imageReference.js";
import { headManifestDigest } from "./registryClient.js";
import { demuxLogs } from "./demuxLogs.js";

/**
 * @file The container runtime over a real docker daemon: pull, read files out of an image without
 * running it (all of a path, or only the files a filter wants), run and steer containers, and
 * inspect them (the tag they were created with and the id of the image they run). It also tells
 * the id of the local image a tag points at, and reads the log of a container (see demuxLogs).
 * A container can mount named volumes, run another command or user, carry labels, and join extra
 * networks before it starts. It answers to more aliases in its main network when the spec has some.
 * Inspect reports the labels too. The network of an app and its sidecars is created and removed here too.
 */

/** Docker `State.Status` strings that do NOT map 1:1 onto our vocabulary. Any status that already
 *  matches a {@link ContainerState} value is used verbatim; anything unrecognized falls back to Unknown. */
const DOCKER_STATE_OVERRIDES: Record<string, ContainerState> = {
    removing: ContainerState.Unknown,
};

function toContainerState(dockerStatus: string): ContainerState {
    const override = DOCKER_STATE_OVERRIDES[dockerStatus];
    if (override) {
        return override;
    }
    return (Object.values(ContainerState) as Array<string>).includes(dockerStatus)
        ? (dockerStatus as ContainerState)
        : ContainerState.Unknown;
}

/** A dockerode error carries the daemon's HTTP status code; 304 means "already in target state". */
function statusCode(error: unknown): number | undefined {
    if (error && typeof error === "object" && "statusCode" in error) {
        const code = (error as { statusCode?: unknown }).statusCode;
        return typeof code === "number" ? code : undefined;
    }
    return undefined;
}

/**
 * Container runtime backed by a real Docker daemon over the mounted socket (Docker-out-of-Docker).
 * The api container mounts `/var/run/docker.sock` and steers sibling app containers on a shared
 * user-defined network, so it reaches them by name and they self-register a reachable host.
 */
export default class DockerContainerRuntime implements IContainerRuntime {
    public readonly available: boolean;

    private readonly _docker: Docker;
    private readonly _network?: string;

    constructor(options: { socketPath?: string; network?: string }) {
        this._docker = new Docker(options.socketPath ? { socketPath: options.socketPath } : undefined);
        this._network = options.network;
        // Optimistic: the socket is validated lazily on first use. Construction never blocks boot.
        this.available = true;
    }

    public async pull(image: string): Promise<void> {
        const stream = await this._docker.pull(image);

        // The daemon reports pull failures inside the progress stream rather than as a transport
        // error, and not every shape reaches followProgress's error callback — a manifest without
        // a matching platform ends the stream quietly. Collect the last message so the reason is
        // available even when the callback claims success.
        let lastMessage = "";

        await new Promise<void>((resolve, reject) => {
            this._docker.modem.followProgress(
                stream,
                (error: Error | null) => {
                    if (error) {
                        reject(new AppError("runtimeError", `Pull of ${image} failed: ${error.message}`));
                        return;
                    }
                    resolve();
                },
                (event: { status?: string; error?: string }) => {
                    if (event?.error) {
                        lastMessage = event.error;
                    } else if (event?.status) {
                        lastMessage = event.status;
                    }
                },
            );
        });

        // A pull that reported success but left no image behind is the failure mode this guards
        // against: without it the missing image only surfaces one step later, as a 404 from
        // container creation that names no cause.
        try {
            await this._docker.getImage(image).inspect();
        } catch {
            throw new AppError(
                "runtimeError",
                `Pull of ${image} reported success but the image is not available locally.`
                + (lastMessage ? ` Last message from the daemon: ${lastMessage}.` : "")
                + " A common cause is an image built for another architecture than this host.",
            );
        }
    }

    public async workingDirectory(image: string): Promise<string | undefined> {
        try {
            const info = await this._docker.getImage(image).inspect();
            return info.Config?.WorkingDir || undefined;
        } catch {
            // Not knowing the working directory is not worth failing a start over — the caller
            // falls back to a convention, and a genuinely missing image fails loudly one step later.
            return undefined;
        }
    }

    public async imageId(image: string): Promise<string | undefined> {
        try {
            return (await this._docker.getImage(image).inspect()).Id || undefined;
        } catch {
            // Not here (never pulled, or removed). That is an answer, not a failure.
            return undefined;
        }
    }

    public async localDigests(image: string): Promise<Array<string>> {
        try {
            return (await this._docker.getImage(image).inspect()).RepoDigests ?? [];
        } catch {
            // The image is not on this host, or the daemon cannot say — either way there is nothing
            // local to compare against.
            return [];
        }
    }

    /**
     * What the tag points at in its registry, asked anonymously by this process with one manifest HEAD.
     *
     * The question goes to the registry, not to `getImage(image).distribution()`: moby's
     * `/distribution/{name}/json` resolves the tag with a HEAD and then GETs the manifest by digest,
     * and Docker Hub counts that GET as a pull — the very thing this question exists to avoid.
     *
     * Asking from this process has a price: a registry the daemon trusts through
     * `/etc/docker/certs.d` is not trusted here unless `NODE_EXTRA_CA_CERTS` names its CA. Such a
     * registry answers `unknown`, and the caller pulls as it did before.
     */
    public async remoteDigest(image: string): Promise<RemoteDigest> {
        let reference: IImageReference;
        try {
            reference = parseImageReference(image);
        } catch (error) {
            return { kind: "unknown", reason: error instanceof Error ? error.message : String(error) };
        }
        return headManifestDigest(reference);
    }

    /**
     * Read files out of an image without running it.
     *
     * `createContainer` allocates the writable layer and the configuration and stops there — the
     * image's ENTRYPOINT and CMD only ever run on `start`, which is precisely what is not called
     * here. So the container is a way to address the image's filesystem, nothing more, and it is
     * removed again whatever happens.
     */
    public async readFiles(image: string, paths: Array<string>, options?: IReadFilesOptions): Promise<Map<string, Array<IAppFile>>> {
        const files = new Map<string, Array<IAppFile>>();
        let container: Docker.Container | undefined;

        try {
            container = await this._docker.createContainer({ Image: image });

            for (const path of paths) {
                // A path the image does not have answers 404 — an absent folder, not a failure.
                const stream = await container.getArchive({ path }).catch(() => undefined);
                if (stream) {
                    files.set(path, await readImageArchive(stream, path, options?.only));
                }
            }
        } catch (error) {
            if (error instanceof AppError) {
                throw error;
            }
            const message = error instanceof Error ? error.message : String(error);
            throw new AppError("runtimeError", `Could not read ${image}: ${message}`);
        } finally {
            await container?.remove({ force: true }).catch(() => undefined);
        }

        return files;
    }

    public async run(spec: ContainerSpec): Promise<ContainerInfo> {
        const network = spec.network ?? this._network;
        const env = spec.env ? Object.entries(spec.env).map(([key, value]) => `${key}=${value}`) : undefined;

        // Docker keys a binding by "<port>/<protocol>", and a HostIp of "" means every interface —
        // which is what an operator who named no address asked for. Exposed alongside the binding
        // so `docker ps` and an image without an EXPOSE line still show what is published.
        const portKey = (p: { container: number; protocol?: 'tcp' | 'udp' }) => `${p.container}/${p.protocol ?? 'tcp'}`;

        const createOptions: Docker.ContainerCreateOptions = {
            Image: spec.image,
            name: spec.name,
            Env: env,
            ...(spec.command ? { Cmd: spec.command } : {}),
            ...(spec.user ? { User: spec.user } : {}),
            ...(spec.labels ? { Labels: spec.labels } : {}),
            ExposedPorts: spec.ports?.length
                ? Object.fromEntries(spec.ports.map((p) => [portKey(p), {}]))
                : undefined,
            HostConfig: {
                NetworkMode: network,
                PortBindings: spec.ports?.length
                    ? Object.fromEntries(
                          spec.ports.map((p) => [
                              portKey(p),
                              [{ HostIp: p.bindAddress ?? '', HostPort: String(p.host) }],
                          ]),
                      )
                    : undefined,
                // Bind-mount the app's persistent config folder (credentials survive recreation).
                Binds: spec.configMount ? [`${spec.configMount.hostPath}:${spec.configMount.containerPath}`] : undefined,
                // Named volumes only. Docker creates a volume the first time a container uses it.
                Mounts: spec.volumes?.length
                    ? spec.volumes.map((volume) => ({ Type: 'volume' as const, Source: volume.name, Target: volume.path, ReadOnly: volume.readOnly === true }))
                    : undefined,
                // Bring the app back after a host or daemon restart. A stop through the core is a
                // manual stop for docker, so a stopped app stays stopped across reboots.
                RestartPolicy: { Name: 'unless-stopped' },
            },
            NetworkingConfig: network
                ? { EndpointsConfig: { [network]: { Aliases: [spec.name, ...(spec.aliases ?? [])] } } }
                : undefined,
        };

        let container: Docker.Container | undefined;
        try {
            container = await this._docker.createContainer(createOptions);
            // createContainer joins only the NetworkMode network. The rest must be joined before start.
            await connectSpecNetworks(this._docker, container.id, spec.extraNetworks);
            await container.start();
            return { containerId: container.id, state: ContainerState.Running, address: spec.name };
        } catch (error) {
            if (container) {
                // Don't leave a created-but-unstarted container behind on a start failure.
                await container.remove({ force: true }).catch(() => undefined);
            }
            const message = error instanceof Error ? error.message : String(error);
            throw new AppError("runtimeError", `Could not run ${spec.image}: ${message}`);
        }
    }

    public async runFrom(sourceContainerId: string, overrides: IContainerCloneOverrides): Promise<ContainerInfo> {
        let source: Docker.ContainerInspectInfo;
        try {
            source = await this._docker.getContainer(sourceContainerId).inspect();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new AppError("runtimeError", `Could not inspect ${sourceContainerId} to derive a container from it: ${message}`);
        }

        let container: Docker.Container | undefined;
        try {
            container = await this._docker.createContainer(deriveCreateOptions(source, overrides));
            // createContainer wires only the NetworkMode network; a source on several (core: DB net
            // + app-proxy net carrying `herp-api` + ingress) needs the rest connected before start.
            await connectExtraNetworks(this._docker, container.id, source, overrides);
            await container.start();
            return { containerId: container.id, state: ContainerState.Running, address: overrides.name, image: overrides.image };
        } catch (error) {
            if (container) {
                await container.remove({ force: true }).catch(() => undefined);
            }
            const message = error instanceof Error ? error.message : String(error);
            throw new AppError("runtimeError", `Could not run ${overrides.image} derived from ${sourceContainerId}: ${message}`);
        }
    }

    public async start(containerId: string): Promise<void> {
        await this._lifecycle(containerId, (container) => container.start());
    }

    public async stop(containerId: string): Promise<void> {
        await this._lifecycle(containerId, (container) => container.stop());
    }

    public async restart(containerId: string): Promise<void> {
        await this._lifecycle(containerId, (container) => container.restart());
    }

    public async remove(containerId: string): Promise<void> {
        await this._lifecycle(containerId, (container) => container.remove({ force: true }));
    }

    public async inspect(containerId: string): Promise<ContainerInfo> {
        try {
            const info = await this._docker.getContainer(containerId).inspect();
            const address = info.Name ? info.Name.replace(/^\//, "") : undefined;
            return {
                // Canonical id, not the handle: inspect accepts a name or a short id (the core's
                // self-detection passes its own hostname), and callers deserve the real id back.
                containerId: info.Id ?? containerId,
                state: toContainerState(info.State?.Status ?? ""),
                address,
                // Config.Image keeps the reference the container was created with (tag included);
                // info.Image would be the content digest, which nothing can follow for updates.
                image: info.Config?.Image || undefined,
                // …but the digest is what names the image that runs, after the tag moved on.
                imageId: info.Image || undefined,
                labels: info.Config?.Labels ?? undefined,
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new AppError("runtimeError", `Could not inspect ${containerId}: ${message}`);
        }
    }

    /**
     * The log of a container, read once and not followed. The container runs without a TTY, so
     * docker answers in frames (see demuxLogs). A log driver that keeps nothing to read (none,
     * syslog) fails with the reason of the daemon in the message.
     */
    public async logs(containerId: string, options: IContainerLogsOptions = {}): Promise<Array<IAppLogLine>> {
        try {
            const raw: unknown = await this._docker.getContainer(containerId).logs({
                stdout: true,
                stderr: true,
                timestamps: true,
                follow: false,
                ...(options.tail !== undefined ? { tail: options.tail } : {}),
                ...(options.since !== undefined ? { since: options.since } : {}),
            });
            return demuxLogs(raw);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new AppError("runtimeError", `Could not read logs of ${containerId}: ${message}`);
        }
    }

    public async ensureNetwork(name: string): Promise<void> {
        try {
            await ensureDockerNetwork(this._docker, name);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new AppError("runtimeError", `Could not create the network ${name}: ${message}`);
        }
    }

    public async removeNetwork(name: string): Promise<void> {
        try {
            await removeDockerNetwork(this._docker, name);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new AppError("runtimeError", `Could not remove the network ${name}: ${message}`);
        }
    }

    /** Run a lifecycle op, tolerating 304 (already in the target state) as a no-op. */
    private async _lifecycle(containerId: string, op: (container: Docker.Container) => Promise<unknown>): Promise<void> {
        try {
            await op(this._docker.getContainer(containerId));
        } catch (error) {
            if (statusCode(error) === 304) {
                return;
            }
            const message = error instanceof Error ? error.message : String(error);
            throw new AppError("runtimeError", `Container operation on ${containerId} failed: ${message}`);
        }
    }
}
