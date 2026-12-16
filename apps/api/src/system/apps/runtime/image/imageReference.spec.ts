import type { IImageReference } from "./imageReference.js";
import { isLoopbackHost, parseImageReference, registryEndpoint, sameRepository } from "./imageReference.js";
import AppError from "../../AppError.js";

/**
 * @file Tests how an image reference is read: registry, repository, tag and digest, the same way
 * the docker daemon reads them.
 */

const DIGEST = `sha256:${"a".repeat(64)}`;

/**
 * Image references, read the way the daemon reads them — the registry URL and the comparison
 * against `RepoDigests` only agree with the daemon when the core normalises the same way.
 */
describe("parseImageReference", () => {
    it.each<[string, IImageReference]>([
        ["nginx", { registry: "docker.io", repository: "library/nginx", tag: "latest", digest: undefined }],
        ["nginx:1.27-alpine", { registry: "docker.io", repository: "library/nginx", tag: "1.27-alpine", digest: undefined }],
        ["acme/shipping", { registry: "docker.io", repository: "acme/shipping", tag: "latest", digest: undefined }],
        ["docker.io/acme/shipping:2", { registry: "docker.io", repository: "acme/shipping", tag: "2", digest: undefined }],
        ["index.docker.io/library/nginx", { registry: "docker.io", repository: "library/nginx", tag: "latest", digest: undefined }],
        ["registry.example.com/herp-apps/shipping:latest", { registry: "registry.example.com", repository: "herp-apps/shipping", tag: "latest", digest: undefined }],
        ["localhost:5000/shipping:dev", { registry: "localhost:5000", repository: "shipping", tag: "dev", digest: undefined }],
        ["localhost:5000/shipping", { registry: "localhost:5000", repository: "shipping", tag: "latest", digest: undefined }],
        ["[::1]:5000/app", { registry: "[::1]:5000", repository: "app", tag: "latest", digest: undefined }],
        [`ghcr.io/acme/shipping@${DIGEST}`, { registry: "ghcr.io", repository: "acme/shipping", tag: undefined, digest: DIGEST }],
        [`ghcr.io/acme/shipping:1.0.0@${DIGEST}`, { registry: "ghcr.io", repository: "acme/shipping", tag: "1.0.0", digest: DIGEST }],
    ])("reads %s", (image, expected) => {
        expect(parseImageReference(image)).toEqual(expected);
    });

    it.each<[string, string]>([
        ["an empty string", ""],
        ["an upper-case repository", "acme/Shipping"],
        ["an invalid tag", "ghcr.io/acme/shipping:-bad"],
        ["an invalid digest", "ghcr.io/acme/shipping@sha256:xyz"],
    ])("refuses %s", (_label, image) => {
        expect(() => parseImageReference(image)).toThrow(AppError);
    });
});

describe("registryEndpoint", () => {
    it("speaks to Docker Hub where its API lives", () => {
        expect(registryEndpoint("docker.io")).toBe("https://registry-1.docker.io");
    });

    it("speaks https to every other registry", () => {
        expect(registryEndpoint("ghcr.io")).toBe("https://ghcr.io");
        expect(registryEndpoint("registry.example.com")).toBe("https://registry.example.com");
    });

    // Docker treats 127.0.0.0/8 registries as insecure by default, and so does this.
    it.each(["localhost:5000", "127.0.0.1:5000", "[::1]:5000"])("speaks plain http to the loopback registry %s", (registry) => {
        expect(registryEndpoint(registry)).toBe(`http://${registry}`);
    });
});

describe("isLoopbackHost", () => {
    it("knows this machine in every spelling, and nothing else", () => {
        expect(isLoopbackHost("localhost")).toBe(true);
        expect(isLoopbackHost("127.0.0.1:8080")).toBe(true);
        expect(isLoopbackHost("[::1]:5000")).toBe(true);
        expect(isLoopbackHost("::1")).toBe(true);
        expect(isLoopbackHost("registry.example.com")).toBe(false);
        expect(isLoopbackHost("localhost.evil.example")).toBe(false);
        expect(isLoopbackHost("[::1")).toBe(false);
    });
});

describe("sameRepository", () => {
    it("compares registry and repository, whatever the tag or digest", () => {
        expect(sameRepository(parseImageReference("nginx:latest"), parseImageReference(`nginx@${DIGEST}`))).toBe(true);
        expect(sameRepository(parseImageReference("nginx"), parseImageReference("docker.io/library/nginx:1"))).toBe(true);
    });

    it("tells a mirror from the original", () => {
        expect(sameRepository(parseImageReference("nginx:latest"), parseImageReference(`registry.example.com/mirror/nginx@${DIGEST}`))).toBe(false);
        expect(sameRepository(parseImageReference("acme/x:1"), parseImageReference("acme/y:1"))).toBe(false);
    });
});
