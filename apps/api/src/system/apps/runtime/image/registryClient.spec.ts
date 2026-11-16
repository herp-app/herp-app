import http from "node:http";
import type { AddressInfo } from "node:net";
import type { IImageReference } from "./imageReference.js";
import { parseImageReference } from "./imageReference.js";
import { acceptableRealm, headManifestDigest, parseChallenge } from "./registryClient.js";

/**
 * @file Tests the registry client against a small registry on the loopback: the digest of a
 * manifest is read with a HEAD request, with and without a token, and nothing more is asked.
 */

const DIGEST = `sha256:${"a".repeat(64)}`;

type Handler = (request: http.IncomingMessage, response: http.ServerResponse) => void;

interface IRecordedRequest {
    method: string;
    url: string;
    headers: http.IncomingHttpHeaders;
}

/**
 * A registry and its token service on the loopback, playing the registry API's auth dance. Every
 * request is recorded, so a spec can prove what was NOT asked — above all, no manifest GET.
 */
describe("headManifestDigest", () => {
    const requests: Array<IRecordedRequest> = [];
    let handler: Handler = (_request, response) => { response.end(); };
    const server = http.createServer((request, response) => {
        requests.push({ method: request.method ?? "", url: request.url ?? "", headers: request.headers });
        handler(request, response);
    });
    let base: string;
    let image: IImageReference;

    beforeAll(async () => {
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
        const { port } = server.address() as AddressInfo;
        base = `http://127.0.0.1:${port}`;
        image = parseImageReference(`127.0.0.1:${port}/acme/shipping:1.0.0`);
    });

    beforeEach(() => {
        requests.length = 0;
    });

    afterEach(() => {
        // The hanging case leaves its socket open; nothing may carry over into the next case.
        server.closeAllConnections();
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    /** A registry that wants a bearer token, hands one out, and lets `answer` reply to the authorised HEAD. */
    const bearerRegistry = (answer: Handler): Handler => (request, response) => {
        if (request.url?.startsWith("/token")) {
            response.writeHead(200, { "content-type": "application/json" });
            response.end(JSON.stringify({ token: "pull-token" }));
            return;
        }
        if (request.headers.authorization !== "Bearer pull-token") {
            response.writeHead(401, {
                "www-authenticate": `Bearer realm="${base}/token",service="test-registry",scope="repository:acme/shipping:pull"`,
            });
            response.end();
            return;
        }
        answer(request, response);
    };

    /** An answer to the HEAD that carries a digest, plus whatever else a case needs. */
    const digestAnswer = (headers: Record<string, string> = {}): Handler => (_request, response) => {
        response.writeHead(200, { "docker-content-digest": DIGEST, ...headers });
        response.end();
    };

    const status = (code: number, headers: Record<string, string> = {}): Handler => (_request, response) => {
        response.writeHead(code, headers);
        response.end();
    };

    const manifestGets = () => requests.filter((request) => request.method === "GET" && request.url.includes("/manifests/"));
    const tokenRequest = () => requests.find((request) => request.url.startsWith("/token"));

    it("follows the anonymous bearer flow with HEADs only", async () => {
        handler = bearerRegistry(digestAnswer());

        expect(await headManifestDigest(image)).toEqual({ kind: "found", digest: DIGEST });

        expect(requests.map((request) => `${request.method} ${request.url.split("?")[0]}`)).toEqual([
            "HEAD /v2/acme/shipping/manifests/1.0.0",
            "GET /token",
            "HEAD /v2/acme/shipping/manifests/1.0.0",
        ]);
        expect(decodeURIComponent(tokenRequest()!.url.split("?")[1])).toBe("service=test-registry&scope=repository:acme/shipping:pull");
        expect(requests[0].headers.authorization).toBeUndefined();
        expect(tokenRequest()!.headers.authorization).toBeUndefined();
        // Without the index types a registry answers with one platform's manifest — a digest
        // that matches nothing the daemon recorded.
        const accept = String(requests[0].headers.accept);
        expect(accept).toContain("application/vnd.oci.image.index.v1+json");
        expect(accept).toContain("application/vnd.docker.distribution.manifest.list.v2+json");
        expect(manifestGets()).toEqual([]);
    });

    it("is denied by a registry that wants a login", async () => {
        handler = status(401, { "www-authenticate": "Basic realm=\"Registry Realm\"" });

        expect(await headManifestDigest(image)).toEqual({ kind: "denied", status: 401 });
        expect(requests).toHaveLength(1);
    });

    it("reads Docker Hub's remaining pull allowance", async () => {
        handler = bearerRegistry(digestAnswer({ "ratelimit-limit": "100;w=21600", "ratelimit-remaining": "0;w=21600" }));

        expect(await headManifestDigest(image)).toEqual({ kind: "found", digest: DIGEST, remaining: 0 });
    });

    it.each<[string, Handler, unknown]>([
        ["404", status(404), { kind: "notFound" }],
        ["403", status(403), { kind: "denied", status: 403 }],
        ["429", status(429), { kind: "rateLimited" }],
        ["500", status(500), { kind: "unknown", reason: "HTTP 500" }],
        ["200 without a digest", status(200), { kind: "unknown", reason: expect.stringContaining("Docker-Content-Digest") }],
    ])("maps a %s answer", async (_label, answer, expected) => {
        handler = answer;

        expect(await headManifestDigest(image)).toEqual(expected);
    });

    it("is denied when the registry refuses even the token it handed out", async () => {
        handler = bearerRegistry(status(401));

        expect(await headManifestDigest(image)).toEqual({ kind: "denied", status: 401 });
    });

    // A compliant registry needs no redirect; following one could leave the registry entirely.
    it("follows no redirect", async () => {
        handler = status(307, { location: "/elsewhere" });

        expect(await headManifestDigest(image)).toEqual({ kind: "unknown", reason: "HTTP 307" });
        expect(requests.map((request) => request.url)).toEqual(["/v2/acme/shipping/manifests/1.0.0"]);
    });

    it("says why a registry that is not there gave no answer", async () => {
        const closed = http.createServer();
        await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", () => resolve()));
        const { port } = closed.address() as AddressInfo;
        await new Promise<void>((resolve) => closed.close(() => resolve()));

        expect(await headManifestDigest(parseImageReference(`127.0.0.1:${port}/acme/shipping:1.0.0`)))
            .toEqual({ kind: "unknown", reason: expect.stringContaining("ECONNREFUSED") });
    });

    it("gives up on a registry that never answers", async () => {
        handler = () => undefined;

        expect(await headManifestDigest(image, { timeoutMs: 200 }))
            .toEqual({ kind: "unknown", reason: expect.stringContaining("timed out") });
    });
});

describe("parseChallenge", () => {
    it("reads Docker Hub's challenge", () => {
        expect(parseChallenge("Bearer realm=\"https://auth.docker.io/token\",service=\"registry.docker.io\",scope=\"repository:library/nginx:pull\"")).toEqual({
            scheme: "bearer",
            params: { realm: "https://auth.docker.io/token", service: "registry.docker.io", scope: "repository:library/nginx:pull" },
        });
    });

    it("keeps a quoted comma inside its value", () => {
        expect(parseChallenge("Bearer realm=\"https://r.example/token\",scope=\"repository:a/b:pull,push\"")?.params.scope).toBe("repository:a/b:pull,push");
    });

    it("reads a Basic challenge", () => {
        expect(parseChallenge("Basic realm=\"Registry Realm\"")).toEqual({ scheme: "basic", params: { realm: "Registry Realm" } });
    });

    it("makes nothing of garbage", () => {
        expect(parseChallenge(undefined)).toBeUndefined();
        expect(parseChallenge("")).toBeUndefined();
        expect(parseChallenge("=nonsense")).toBeUndefined();
        expect(parseChallenge("Bearer ,,,nonsense")).toEqual({ scheme: "bearer", params: {} });
    });
});

describe("acceptableRealm", () => {
    it("always accepts an https token service", () => {
        expect(acceptableRealm("https://ghcr.io", "https://ghcr.io/token")).toBe(true);
        expect(acceptableRealm("http://127.0.0.1:5000", "https://auth.example/token")).toBe(true);
    });

    // Nothing goes out in clear text off this host, and https is never talked down.
    it("accepts plain http only from a plain-http registry, to this machine", () => {
        expect(acceptableRealm("http://127.0.0.1:5000", "http://127.0.0.1:5000/token")).toBe(true);
        expect(acceptableRealm("http://127.0.0.1:5000", "http://auth.example/token")).toBe(false);
        expect(acceptableRealm("https://ghcr.io", "http://127.0.0.1/token")).toBe(false);
        expect(acceptableRealm("https://ghcr.io", "ftp://ghcr.io/token")).toBe(false);
        expect(acceptableRealm("https://ghcr.io", "not a url")).toBe(false);
    });
});
