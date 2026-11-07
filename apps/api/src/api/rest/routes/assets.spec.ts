import { jest } from "@jest/globals";
import type User from "../../../system/user/User.js";
import type { IAssetBlob } from "herp-types";
import { Readable } from "node:stream";
import Fastify from "fastify";
import { errorHandling } from "../general/errorHandling.js";
import { pluginMultipart } from "../plugins/multipart.js";
import { routeAssets } from "./assets.js";
import AssetResolver from "../../../resolvers/AssetResolver.js";

/**
 * @file Spec of the asset blob routes' type and safety headers: a stored file is served as exactly
 * one media type and never sniffed into another, everything but a PDF runs sandboxed instead of as
 * herp — an html or svg file opened from its URL, a type list a browser would read as html — and a
 * 304 carries the same headers, so a copy a browser kept gets the sandbox too.
 */

const ASSET = "Content__system__assets.6ad000000000000000000001";
const USER = { _hid: "Content__system__users.6ad000000000000000000009" } as unknown as User;

/** Lets the asset resolver answer one stored file of the given type. */
function storedFile(mimeType: string, content: string): void {
    const blob: IAssetBlob = { key: "k1", size: content.length, mimeType, checksum: "c1" };
    const stat = { size: content.length, mtimeMs: 0 };
    const resolver = AssetResolver.getInstance();
    jest.spyOn(resolver, "getBlobInfo").mockResolvedValue({ blob, filename: "file", stat });
    jest.spyOn(resolver, "getBlobStream").mockImplementation(async () => ({ stream: Readable.from([Buffer.from(content)]), blob, filename: "file", stat }));
    jest.spyOn(resolver, "getVersionBlobStream").mockImplementation(async () => ({ stream: Readable.from([Buffer.from(content)]), blob, filename: "file", stat }));
}

describe("asset blob routes", () => {
    const fastify = Fastify();

    beforeAll(async () => {
        errorHandling(fastify);
        pluginMultipart(fastify);
        // Stands in for the authentication, which sets the verified user.
        fastify.addHook("onRequest", (request, _reply, done) => {
            request.User = USER;
            done();
        });
        routeAssets(fastify);
        await fastify.ready();
    });

    afterAll(async () => {
        await fastify.close();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("sandboxes an html file and keeps its type", async () => {
        storedFile("text/html", "<script>alert(1)</script>");

        const response = await fastify.inject({ method: "GET", url: `/api/assets/${ASSET}/blob` });

        expect(response.statusCode).toBe(200);
        expect(response.headers["content-type"]).toBe("text/html");
        expect(response.headers["content-security-policy"]).toMatch(/^sandbox;/);
        expect(response.headers["x-content-type-options"]).toBe("nosniff");
    });

    it("serves a type list a browser would read as html as a sandboxed download", async () => {
        storedFile("text/plain, text/html", "<script>alert(1)</script>");

        const response = await fastify.inject({ method: "GET", url: `/api/assets/${ASSET}/blob` });

        expect(response.statusCode).toBe(200);
        expect(response.headers["content-type"]).toBe("application/octet-stream");
        expect(response.headers["content-security-policy"]).toMatch(/^sandbox;/);
    });

    it("sandboxes an svg file on a range request too", async () => {
        storedFile("image/svg+xml", "<svg onload=\"alert(1)\"/>");

        const response = await fastify.inject({ method: "GET", url: `/api/assets/${ASSET}/blob`, headers: { range: "bytes=0-3" } });

        expect(response.statusCode).toBe(206);
        expect(response.headers["content-security-policy"]).toMatch(/^sandbox;/);
    });

    it("sends the sandbox with a 304, under an ETag a copy from before it does not match", async () => {
        storedFile("image/svg+xml", "<svg/>");

        const first = await fastify.inject({ method: "GET", url: `/api/assets/${ASSET}/blob` });
        const stale = await fastify.inject({ method: "GET", url: `/api/assets/${ASSET}/blob`, headers: { "if-none-match": "\"k1\"" } });
        const current = await fastify.inject({ method: "GET", url: `/api/assets/${ASSET}/blob`, headers: { "if-none-match": String(first.headers.etag) } });

        expect(first.headers.etag).not.toBe("\"k1\"");
        expect(stale.statusCode).toBe(200);
        expect(current.statusCode).toBe(304);
        expect(current.headers["content-security-policy"]).toMatch(/^sandbox;/);
    });

    it("leaves a PDF unsandboxed so the browser's viewer draws it", async () => {
        storedFile("application/pdf", "%PDF-1.7");

        const response = await fastify.inject({ method: "GET", url: `/api/assets/${ASSET}/blob` });

        expect(response.statusCode).toBe(200);
        expect(response.headers["content-type"]).toBe("application/pdf");
        expect(response.headers["content-security-policy"]).toBeUndefined();
        expect(response.headers["x-content-type-options"]).toBe("nosniff");
    });

    it("sandboxes an html file in a version download", async () => {
        storedFile("text/html", "<p>old</p>");

        const response = await fastify.inject({ method: "GET", url: `/api/assets/${ASSET}/versions/v1/blob` });

        expect(response.statusCode).toBe(200);
        expect(response.headers["content-disposition"]).toMatch(/^attachment;/);
        expect(response.headers["content-security-policy"]).toMatch(/^sandbox;/);
        expect(response.headers["x-content-type-options"]).toBe("nosniff");
    });
});
