import FakeContainerRuntime from "../../../../test/FakeContainerRuntime.js";
import NoneContainerRuntime from "./NoneContainerRuntime.js";
import DockerContainerRuntime from "./DockerContainerRuntime.js";
import ContainerRuntimeService, { createContainerRuntime } from "./ContainerRuntimeService.js";
import AppError from "../AppError.js";
import type { ContainerSpec } from "./ContainerRuntime.js";
import type { IAppLogLine } from "herp-types";

/**
 * @file Specs of the container runtimes: the fake one the tests use (lifecycle, registry digests,
 * the image id a container runs or a tag points at, reading files out of an image, the container
 * log), the off-switch, the docker runtime's inspect, image id and log, and how the runtime is picked
 * and injected. Also the networks and the sidecar parts of a spec: named volumes, command, user,
 * labels and extra networks, in the fake, the off-switch and the docker runtime. Like docker, the fake
 * refuses a network nobody created, only the shared network of the api is there from the start. A
 * container answers to its name and its aliases only in the networks it is in, and only while it
 * runs. The fake models this name lookup, and the docker runtime gives the aliases to its main network.
 */

const DIGEST = `sha256:${"a".repeat(64)}`;

const SPEC: ContainerSpec = {
    image: "ghcr.io/acme/shipping:1.0.0",
    name: "shipping-herp-app",
    network: "herp",
    env: { HERP_APP_HOST: "shipping-herp-app" },
};

describe("FakeContainerRuntime", () => {
    it("runs a container and reports it running at its network alias", async () => {
        const runtime = new FakeContainerRuntime();
        await runtime.pull(SPEC.image);
        const info = await runtime.run(SPEC);

        expect(runtime.pulled).toEqual([SPEC.image]);
        expect(info.state).toBe("running");
        expect(info.address).toBe(SPEC.name);
        expect(info.containerId).toBe("fake-container-1");
    });

    it("transitions state across stop / start / restart and records the calls", async () => {
        const runtime = new FakeContainerRuntime();
        const { containerId } = await runtime.run(SPEC);

        await runtime.stop(containerId);
        expect((await runtime.inspect(containerId)).state).toBe("exited");

        await runtime.start(containerId);
        expect((await runtime.inspect(containerId)).state).toBe("running");

        await runtime.restart(containerId);
        expect((await runtime.inspect(containerId)).state).toBe("running");

        expect(runtime.calls.map((c) => c.op)).toEqual(["run", "stop", "start", "restart"]);
    });

    it("removes a container so it can no longer be inspected", async () => {
        const runtime = new FakeContainerRuntime();
        const { containerId } = await runtime.run(SPEC);
        await runtime.remove(containerId);
        await expect(runtime.inspect(containerId)).rejects.toBeInstanceOf(AppError);
    });

    // The image id names the exact image the container runs, even after its tag moved on.
    it("reports the image id a container runs, the reference itself when none is set", async () => {
        const runtime = new FakeContainerRuntime();
        const { containerId } = await runtime.run(SPEC);
        expect((await runtime.inspect(containerId)).imageId).toBe(SPEC.image);

        runtime.imageIds.set(SPEC.image, DIGEST);
        expect((await runtime.inspect(containerId)).imageId).toBe(DIGEST);
    });

    it("knows the image id a reference points at, and nothing for an image it does not hold", async () => {
        const runtime = new FakeContainerRuntime();
        expect(await runtime.imageId(SPEC.image)).toBeUndefined();

        runtime.imageFiles.set(SPEC.image, new Map());
        expect(await runtime.imageId(SPEC.image)).toBe(SPEC.image);

        runtime.imageIds.set(SPEC.image, DIGEST);
        expect(await runtime.imageId(SPEC.image)).toBe(DIGEST);
    });

    // Docker names a single file by its basename, whatever folder it sits in.
    it("reads one file out of a packaged folder, named like docker names it", async () => {
        const runtime = new FakeContainerRuntime();
        runtime.imageFiles.set(SPEC.image, new Map([["/srv/docs", [{ name: "guide/index.md", content: "# Hi" }]]]));

        const found = await runtime.readFiles(SPEC.image, ["/srv/docs/guide/index.md", "/srv/docs/gone.md"]);

        expect([...found.entries()]).toEqual([["/srv/docs/guide/index.md", [{ name: "index.md", content: "# Hi" }]]]);
    });

    it("keeps only the files the filter wants", async () => {
        const runtime = new FakeContainerRuntime();
        runtime.imageFiles.set(SPEC.image, new Map([["/srv/docs", [{ name: "index.md", content: "# Hi" }, { name: "a.png", content: "", encoding: "base64" as const }]]]));

        const found = await runtime.readFiles(SPEC.image, ["/srv/docs"], { only: (name) => name.endsWith(".md") });

        expect(found.get("/srv/docs")?.map((file) => file.name)).toEqual(["index.md"]);
    });

    // Like docker, one path that breaks a limit fails the whole batch.
    it("fails the whole read for a path that is set to fail", async () => {
        const runtime = new FakeContainerRuntime();
        runtime.failingPaths.set("/srv/docs", new AppError("badData", "too big"));

        await expect(runtime.readFiles(SPEC.image, ["/srv/README.md", "/srv/docs"])).rejects.toThrow("too big");
    });

    // The default is what keeps every sweep spec that never sets a registry pulling.
    it("records every registry question and answers unknown by default", async () => {
        const runtime = new FakeContainerRuntime();

        expect(await runtime.remoteDigest(SPEC.image)).toMatchObject({ kind: "unknown" });
        expect(runtime.digestChecks).toEqual([SPEC.image]);
    });

    it("adopts what the registry holds when it pulls, in Docker's normalised form", async () => {
        const runtime = new FakeContainerRuntime();
        runtime.registry.set("nginx", { kind: "found", digest: DIGEST });

        await runtime.pull("nginx");

        expect(await runtime.localDigests("nginx")).toEqual([`docker.io/library/nginx@${DIGEST}`]);
    });

    it("holds no digest for a pull the registry knows nothing about", async () => {
        const runtime = new FakeContainerRuntime();

        await runtime.pull(SPEC.image);

        expect(await runtime.localDigests(SPEC.image)).toEqual([]);
    });

    describe("logs", () => {
        const LINES: Array<IAppLogLine> = [
            { stream: "stdout", time: "2026-11-15T10:00:00.100000000Z", line: "one" },
            { stream: "stderr", time: "2026-11-15T10:00:01.000000000Z", line: "two" },
            { stream: "stdout", time: "2026-11-15T10:00:02.000000000Z", line: "three" },
        ];

        it("reads the log of a container, by id or by name", async () => {
            const runtime = new FakeContainerRuntime();
            const { containerId } = await runtime.run(SPEC);
            runtime.containerLogs.set(containerId, LINES);

            expect(await runtime.logs(containerId)).toEqual(LINES);
            expect(await runtime.logs(SPEC.name)).toEqual(LINES);
        });

        it("keeps only the last lines for a tail", async () => {
            const runtime = new FakeContainerRuntime();
            const { containerId } = await runtime.run(SPEC);
            runtime.containerLogs.set(containerId, LINES);

            expect((await runtime.logs(containerId, { tail: 2 })).map((entry) => entry.line)).toEqual(["two", "three"]);
        });

        // Like docker, since includes a line written at that very time.
        it("keeps the lines from since on, that line included", async () => {
            const runtime = new FakeContainerRuntime();
            const { containerId } = await runtime.run(SPEC);
            runtime.containerLogs.set(containerId, LINES);

            expect((await runtime.logs(containerId, { since: 1794736801 })).map((entry) => entry.line)).toEqual(["two", "three"]);
        });

        it("has an empty log for a container that wrote nothing, and fails for an unknown one", async () => {
            const runtime = new FakeContainerRuntime();
            const { containerId } = await runtime.run(SPEC);

            expect(await runtime.logs(containerId)).toEqual([]);
            await expect(runtime.logs("gone")).rejects.toMatchObject({ status: "runtimeError" });
        });
    });
});

describe("NoneContainerRuntime", () => {
    it("is unavailable and throws runtimeUnavailable on every operation", async () => {
        const runtime = new NoneContainerRuntime();
        expect(runtime.available).toBe(false);

        await expect(runtime.pull(SPEC.image)).rejects.toMatchObject({ status: "runtimeUnavailable" });
        await expect(runtime.run(SPEC)).rejects.toMatchObject({ status: "runtimeUnavailable" });
        await expect(runtime.start("x")).rejects.toMatchObject({ status: "runtimeUnavailable" });
        await expect(runtime.stop("x")).rejects.toMatchObject({ status: "runtimeUnavailable" });
        await expect(runtime.restart("x")).rejects.toMatchObject({ status: "runtimeUnavailable" });
        await expect(runtime.remove("x")).rejects.toMatchObject({ status: "runtimeUnavailable" });
        await expect(runtime.inspect("x")).rejects.toMatchObject({ status: "runtimeUnavailable" });
        await expect(runtime.remoteDigest(SPEC.image)).rejects.toMatchObject({ status: "runtimeUnavailable" });
        await expect(runtime.logs("x")).rejects.toMatchObject({ status: "runtimeUnavailable" });
    });

    it("holds no image digests, without complaining", async () => {
        expect(await new NoneContainerRuntime().localDigests(SPEC.image)).toEqual([]);
    });

    it("holds no image ids, without complaining", async () => {
        expect(await new NoneContainerRuntime().imageId(SPEC.image)).toBeUndefined();
    });
});

describe("DockerContainerRuntime", () => {
    // Config.Image keeps the tag for the updates, Image is the id of the image the container runs.
    it("inspects a container with the tag it was created with and the id of its image", async () => {
        const runtime = new DockerContainerRuntime({});
        const docker = {
            getContainer: () => ({
                inspect: async () => ({ Id: "abc", Name: "/shipping-herp-app", State: { Status: "running" }, Config: { Image: SPEC.image }, Image: DIGEST }),
            }),
        };
        (runtime as unknown as { _docker: typeof docker })._docker = docker;

        expect(await runtime.inspect("shipping-herp-app")).toEqual({
            containerId: "abc",
            state: "running",
            address: "shipping-herp-app",
            image: SPEC.image,
            imageId: DIGEST,
        });
    });

    // The labels tell a sidecar of an app from a container someone else started under that name.
    it("reports the labels a container was created with", async () => {
        const runtime = new DockerContainerRuntime({});
        const docker = {
            getContainer: () => ({
                inspect: async () => ({ Id: "abc", Name: "/pdf-gotenberg", State: { Status: "running" }, Config: { Image: SPEC.image, Labels: { "herp.app": "App.1" } }, Image: DIGEST }),
            }),
        };
        (runtime as unknown as { _docker: typeof docker })._docker = docker;

        expect((await runtime.inspect("pdf-gotenberg")).labels).toEqual({ "herp.app": "App.1" });
    });
});

describe("DockerContainerRuntime imageId", () => {
    const withImage = (inspect: () => Promise<{ Id?: string }>) => {
        const runtime = new DockerContainerRuntime({});
        const docker = { getImage: () => ({ inspect }) };
        (runtime as unknown as { _docker: typeof docker })._docker = docker;
        return runtime;
    };

    it("is the id of the local image a tag points at", async () => {
        expect(await withImage(async () => ({ Id: DIGEST })).imageId(SPEC.image)).toBe(DIGEST);
    });

    it("is undefined for an image that is not here", async () => {
        expect(await withImage(async () => { throw new Error("no such image"); }).imageId(SPEC.image)).toBeUndefined();
    });
});

describe("DockerContainerRuntime logs", () => {
    /** A docker whose container answers logs with this, and remembers what it was asked. */
    const withLogs = (answer: () => Promise<unknown>) => {
        const asked: Array<Record<string, unknown>> = [];
        const runtime = new DockerContainerRuntime({});
        const docker = { getContainer: () => ({ logs: async (options: Record<string, unknown>) => { asked.push(options); return answer(); } }) };
        (runtime as unknown as { _docker: typeof docker })._docker = docker;
        return { runtime, asked };
    };

    /** One docker frame on stream 2 (stderr). */
    const stderrFrame = (text: string): Buffer => {
        const payload = Buffer.from(text, "utf8");
        const header = Buffer.alloc(8);
        header.writeUInt8(2, 0);
        header.writeUInt32BE(payload.length, 4);
        return Buffer.concat([header, payload]);
    };

    it("asks for both streams with times, once, and reads the frames", async () => {
        const { runtime, asked } = withLogs(async () => stderrFrame("2026-11-15T10:00:00.5Z boom\n"));

        const lines = await runtime.logs("shipping-herp-app", { tail: 200, since: 1794736800.5 });

        expect(asked).toEqual([{ stdout: true, stderr: true, timestamps: true, follow: false, tail: 200, since: 1794736800.5 }]);
        expect(lines).toEqual([{ stream: "stderr", time: "2026-11-15T10:00:00.500000000Z", line: "boom" }]);
    });

    it("leaves out tail and since when they are not given", async () => {
        const { runtime, asked } = withLogs(async () => Buffer.alloc(0));

        expect(await runtime.logs("shipping-herp-app")).toEqual([]);
        expect(asked).toEqual([{ stdout: true, stderr: true, timestamps: true, follow: false }]);
    });

    // A log driver that cannot be read (none, syslog) says so, and the reason stays in the message.
    it("fails with runtimeError and keeps what the daemon said", async () => {
        const { runtime } = withLogs(async () => { throw new Error("configured logging driver does not support reading"); });

        await expect(runtime.logs("shipping-herp-app")).rejects.toMatchObject({
            status: "runtimeError",
            message: expect.stringMatching(/Could not read logs of shipping-herp-app: configured logging driver does not support reading/),
        });
    });
});

describe("createContainerRuntime", () => {
    it("returns the off-switch for provider none", () => {
        const runtime = createContainerRuntime({ provider: "none" });
        expect(runtime).toBeInstanceOf(NoneContainerRuntime);
        expect(runtime.available).toBe(false);
    });

    it("returns a Docker runtime for provider docker without touching the daemon", () => {
        const runtime = createContainerRuntime({ provider: "docker", socketPath: "/var/run/docker.sock", network: "herp" });
        expect(runtime).toBeInstanceOf(DockerContainerRuntime);
        expect(runtime.available).toBe(true);
    });
});

describe("ContainerRuntimeService", () => {
    it("returns an injected runtime and can reset it", () => {
        const fake = new FakeContainerRuntime();
        ContainerRuntimeService.getInstance().setRuntime(fake);
        expect(ContainerRuntimeService.getInstance().runtime).toBe(fake);
        ContainerRuntimeService.getInstance().setRuntime(undefined);
    });
});

describe("networks, volumes and the sidecar parts of a spec", () => {
    const SIDECAR: ContainerSpec = {
        image: "gotenberg/gotenberg:8.12.0",
        name: "pdf-gotenberg",
        network: "herp-app-pdf",
        command: ["gotenberg", "--api-timeout=60s"],
        user: "1000",
        volumes: [{ name: "herp-app-pdf-cache", path: "/cache", readOnly: true }],
    };

    it("creates a network once and removes it again in the fake", async () => {
        const runtime = new FakeContainerRuntime();
        await runtime.ensureNetwork("herp-app-pdf");
        await runtime.ensureNetwork("herp-app-pdf");
        expect([...runtime.networks]).toEqual(["herp-app-pdf"]);

        await runtime.removeNetwork("herp-app-pdf");
        await runtime.removeNetwork("herp-app-pdf");
        expect(runtime.networks.size).toBe(0);
        expect(runtime.calls.map((c) => c.op)).toEqual(["ensureNetwork", "ensureNetwork", "removeNetwork", "removeNetwork"]);
    });

    // Like docker: a container cannot join a network that does not exist, and a network with
    // containers in it cannot be removed.
    it("refuses a missing extra network and the removal of a network in use in the fake", async () => {
        const runtime = new FakeContainerRuntime();
        await expect(runtime.run({ ...SPEC, extraNetworks: [{ network: "herp-app-pdf" }] })).rejects.toBeInstanceOf(AppError);

        await runtime.ensureNetwork("herp-app-pdf");
        const app = await runtime.run({ ...SPEC, extraNetworks: [{ network: "herp-app-pdf" }] });
        await expect(runtime.removeNetwork("herp-app-pdf")).rejects.toBeInstanceOf(AppError);

        await runtime.remove(app.containerId);
        await runtime.ensureNetwork("herp-app-pdf");
        const sidecar = await runtime.run(SIDECAR);
        expect(runtime.getContainer(sidecar.containerId)?.spec).toEqual(SIDECAR);
        await expect(runtime.removeNetwork("herp-app-pdf")).rejects.toBeInstanceOf(AppError);
    });

    // A sidecar started on the app network before ensureNetwork would fail on real docker.
    it("refuses a main network nobody created in the fake, but the shared network of the api is there", async () => {
        const runtime = new FakeContainerRuntime();
        await expect(runtime.run(SIDECAR)).rejects.toBeInstanceOf(AppError);

        await runtime.run(SPEC);
        await runtime.run({ ...SPEC, name: "without-network", network: undefined });
        await runtime.ensureNetwork("herp-app-pdf");
        await runtime.run(SIDECAR);
        expect(runtime.calls.filter((c) => c.op === "run")).toHaveLength(3);
    });

    it("keeps the labels of a container and reports them on inspect in the fake", async () => {
        const runtime = new FakeContainerRuntime();
        const info = await runtime.run({ ...SPEC, labels: { "herp.app": "App.1", "herp.sidecar": "gotenberg" } });

        expect((await runtime.inspect(info.containerId)).labels).toEqual({ "herp.app": "App.1", "herp.sidecar": "gotenberg" });
        expect((await runtime.inspect((await runtime.run({ ...SPEC, name: "plain" })).containerId)).labels).toBeUndefined();
    });

    // Docker resolves a name only inside a network the container is in. The short name of a sidecar
    // must stay in the network of its app, or the sidecars of two apps would answer to the same name.
    it("finds a container by its name and its aliases only in its own networks, and only while it runs, in the fake", async () => {
        const runtime = new FakeContainerRuntime();
        await runtime.ensureNetwork("herp-app-pdf");
        const sidecar = await runtime.run({ ...SIDECAR, aliases: ["gotenberg"] });
        await runtime.run({ ...SPEC, extraNetworks: [{ network: "herp-app-pdf", aliases: ["pdf"] }] });

        expect(runtime.resolveName("herp-app-pdf", "gotenberg")).toEqual(["pdf-gotenberg"]);
        expect(runtime.resolveName("herp-app-pdf", "pdf-gotenberg")).toEqual(["pdf-gotenberg"]);
        expect(runtime.resolveName("herp", "gotenberg")).toEqual([]);
        expect(runtime.resolveName("herp-app-pdf", "pdf")).toEqual(["shipping-herp-app"]);
        expect(runtime.resolveName("herp", "shipping-herp-app")).toEqual(["shipping-herp-app"]);

        await runtime.stop(sidecar.containerId);
        expect(runtime.resolveName("herp-app-pdf", "gotenberg")).toEqual([]);
    });

    it("gives a docker container its extra aliases on its main network, next to its name", async () => {
        let created: Record<string, unknown> = {};
        const docker = {
            createContainer: async (options: Record<string, unknown>) => {
                created = options;
                return { id: "c1", start: async () => undefined, remove: async () => undefined };
            },
            getNetwork: () => ({ connect: async () => undefined }),
        };
        const runtime = new DockerContainerRuntime({ network: "herp" });
        (runtime as unknown as { _docker: typeof docker })._docker = docker;

        await runtime.run({ ...SIDECAR, aliases: ["gotenberg"] });

        expect(created).toMatchObject({
            NetworkingConfig: { EndpointsConfig: { "herp-app-pdf": { Aliases: ["pdf-gotenberg", "gotenberg"] } } },
        });
    });

    it("has no networks without container management", async () => {
        const runtime = new NoneContainerRuntime();
        await expect(runtime.ensureNetwork("herp-app-pdf")).rejects.toMatchObject({ status: "runtimeUnavailable" });
        await expect(runtime.removeNetwork("herp-app-pdf")).rejects.toMatchObject({ status: "runtimeUnavailable" });
    });

    it("creates a docker container with named volumes, command and user, and joins the extra networks before it starts", async () => {
        const steps: Array<string> = [];
        let created: Record<string, unknown> = {};
        const docker = {
            createContainer: async (options: Record<string, unknown>) => {
                created = options;
                steps.push("create");
                return { id: "c1", start: async () => { steps.push("start"); }, remove: async () => undefined };
            },
            getNetwork: (network: string) => ({
                connect: async (options: { Container: string; EndpointConfig: { Aliases?: Array<string> } }) => {
                    steps.push(`connect ${network} ${options.Container} ${(options.EndpointConfig.Aliases ?? []).join(",")}`);
                },
            }),
        };
        const runtime = new DockerContainerRuntime({ network: "herp" });
        (runtime as unknown as { _docker: typeof docker })._docker = docker;

        await runtime.run({
            ...SPEC,
            extraNetworks: [{ network: "herp-app-pdf", aliases: ["shipping-herp-app"] }],
            volumes: SIDECAR.volumes,
            command: SIDECAR.command,
            user: "1000",
            labels: { "herp.app": "App.1" },
        });

        expect(steps).toEqual(["create", "connect herp-app-pdf c1 shipping-herp-app", "start"]);
        expect(created).toMatchObject({
            Cmd: ["gotenberg", "--api-timeout=60s"],
            User: "1000",
            Labels: { "herp.app": "App.1" },
            HostConfig: { Mounts: [{ Type: "volume", Source: "herp-app-pdf-cache", Target: "/cache", ReadOnly: true }] },
        });
    });
});
