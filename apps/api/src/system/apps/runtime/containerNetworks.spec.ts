import type Docker from "dockerode";
import type { IContainerCloneOverrides } from "./containerClone.js";
import { connectExtraNetworks, connectSpecNetworks, ensureDockerNetwork, removeDockerNetwork } from "./containerNetworks.js";

/**
 * @file Specs of the network helpers over docker: joining the networks of a clone and of a spec
 * between create and start, creating the network of an app only when it is missing, with the labels
 * it is given, and removing it again where a missing network is no failure.
 */

/** A docker error with the status code the daemon answered with. */
function dockerError(statusCode: number, message: string): Error & { statusCode: number } {
    return Object.assign(new Error(message), { statusCode });
}

/** A fake docker that knows these networks and writes down what it is asked. */
function fakeDocker(existing: Array<string>, failures: { create?: Error; remove?: Error } = {}) {
    const networks = new Set(existing);
    const calls: Array<string> = [];
    const docker = {
        getNetwork: (name: string) => ({
            inspect: async () => {
                calls.push(`inspect ${name}`);
                if (!networks.has(name)) {
                    throw dockerError(404, `network ${name} not found`);
                }
                return { Name: name };
            },
            remove: async () => {
                calls.push(`remove ${name}`);
                if (failures.remove) {
                    throw failures.remove;
                }
                if (!networks.delete(name)) {
                    throw dockerError(404, `network ${name} not found`);
                }
            },
            connect: async (options: { Container: string; EndpointConfig: { Aliases?: Array<string> } }) => {
                calls.push(`connect ${name} ${options.Container} ${(options.EndpointConfig.Aliases ?? []).join(",")}`);
            },
        }),
        createNetwork: async (options: { Name: string; Driver: string; Internal: boolean; Labels?: Record<string, string> }) => {
            const labels = options.Labels ? ` labels=${JSON.stringify(options.Labels)}` : "";
            calls.push(`create ${options.Name} ${options.Driver} internal=${String(options.Internal)}${labels}`);
            if (failures.create) {
                throw failures.create;
            }
            networks.add(options.Name);
            return {};
        },
    };
    return { docker: docker as unknown as Docker, calls, networks };
}

describe("ensureDockerNetwork", () => {
    it("creates a missing network as a bridge that is not internal", async () => {
        const { docker, calls, networks } = fakeDocker([]);
        await ensureDockerNetwork(docker, "herp-app-pdf");
        expect(calls).toEqual(["inspect herp-app-pdf", "create herp-app-pdf bridge internal=false"]);
        expect(networks.has("herp-app-pdf")).toBe(true);
    });

    // The label tells which herp instance created the network (containerRuntime.namespace).
    it("creates the network with the labels it is given", async () => {
        const { docker, calls } = fakeDocker([]);
        await ensureDockerNetwork(docker, "acme-herp-app-pdf", { "herp.instance": "acme" });
        expect(calls).toEqual(["inspect acme-herp-app-pdf", 'create acme-herp-app-pdf bridge internal=false labels={"herp.instance":"acme"}']);
    });

    it("creates the network without a labels key when there are none", async () => {
        const { docker, calls } = fakeDocker([]);
        await ensureDockerNetwork(docker, "herp-app-pdf", {});
        expect(calls).toEqual(["inspect herp-app-pdf", "create herp-app-pdf bridge internal=false"]);
    });

    it("leaves a network that is there alone", async () => {
        const { docker, calls } = fakeDocker(["herp-app-pdf"]);
        await ensureDockerNetwork(docker, "herp-app-pdf");
        expect(calls).toEqual(["inspect herp-app-pdf"]);
    });

    // Two flows can ensure the same network at the same time; the second create then gets 409.
    it("takes a create that lost the race as done", async () => {
        const { docker } = fakeDocker([], { create: dockerError(409, "network with name herp-app-pdf already exists") });
        await expect(ensureDockerNetwork(docker, "herp-app-pdf")).resolves.toBeUndefined();
    });

    it("fails on any other answer", async () => {
        const { docker } = fakeDocker([], { create: dockerError(500, "boom") });
        await expect(ensureDockerNetwork(docker, "herp-app-pdf")).rejects.toThrow("boom");
    });
});

describe("removeDockerNetwork", () => {
    it("removes the network, and a network that is gone is no failure", async () => {
        const { docker, networks } = fakeDocker(["herp-app-pdf"]);
        await removeDockerNetwork(docker, "herp-app-pdf");
        await removeDockerNetwork(docker, "herp-app-pdf");
        expect(networks.size).toBe(0);
    });

    it("fails when docker refuses, for example while a container is still in it", async () => {
        const { docker } = fakeDocker(["herp-app-pdf"], { remove: dockerError(403, "network has active endpoints") });
        await expect(removeDockerNetwork(docker, "herp-app-pdf")).rejects.toThrow("active endpoints");
    });
});

describe("connectSpecNetworks", () => {
    it("joins every extra network with its aliases, and nothing without any", async () => {
        const { docker, calls } = fakeDocker([]);
        await connectSpecNetworks(docker, "c1", [{ network: "herp-app-pdf", aliases: ["pdf"] }, { network: "other" }]);
        await connectSpecNetworks(docker, "c2", undefined);
        expect(calls).toEqual(["connect herp-app-pdf c1 pdf", "connect other c1 "]);
    });
});

describe("connectExtraNetworks", () => {
    it("joins the networks of the source beyond the primary one", async () => {
        const { docker, calls } = fakeDocker([]);
        const source = {
            HostConfig: { NetworkMode: "herp" },
            NetworkSettings: { Networks: { herp: { Aliases: ["herp-api"] }, db: { Aliases: ["herp-api"] } } },
        } as unknown as Docker.ContainerInspectInfo;
        const overrides: IContainerCloneOverrides = { image: "herp/api:2.0.0", name: "herp-api-next" };

        await connectExtraNetworks(docker, "c1", source, overrides);

        expect(calls).toEqual(["connect db c1 herp-api-next"]);
    });
});
