import FakeContainerRuntime from "./FakeContainerRuntime.js";
import NoneContainerRuntime from "./NoneContainerRuntime.js";
import DockerContainerRuntime from "./DockerContainerRuntime.js";
import ContainerRuntimeService, { createContainerRuntime } from "./ContainerRuntimeService.js";
import AppError from "../AppError.js";
import type { ContainerSpec } from "./ContainerRuntime.js";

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
    });

    it("holds no image digests, without complaining", async () => {
        expect(await new NoneContainerRuntime().localDigests(SPEC.image)).toEqual([]);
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
