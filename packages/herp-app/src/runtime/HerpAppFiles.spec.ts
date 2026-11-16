import { afterEach, describe, expect, it } from "@jest/globals";
import type { IApp, IAppInstallationData } from "herp-types";
import type HerpConnect from "herp-connect";
import { APP_FILE_TOKEN_HEADER } from "herp-types";
import HerpAppInstance from "./HerpAppInstance.js";

/**
 * The park-and-hand-over side of the file contract: fastify.inject plays the
 * core's fetch, so the token gate and the expiry answer are covered without a
 * running core.
 */
describe("HerpAppFiles", () => {

    const instances: HerpAppInstance[] = [];

    afterEach(async () => {
        for (const instance of instances.splice(0)) await instance.files.clear();
    });

    function createInstance(): HerpAppInstance {
        const connector = { rest: { post: async () => ({ data: {}, status: 200 }) } } as unknown as HerpConnect;
        const config = {
            _hid: "App.657b2407a7c3fb2008e1c2ab",
            type: "app",
            bundle: "spec",
            name: "pdf.herp.app",
            label: "PDF",
            host: "http://localhost",
            port: 4998,
            version: "1.0.0",
        } as unknown as IApp;
        const instance = new HerpAppInstance(connector, config, {} as IAppInstallationData);
        instances.push(instance);
        return instance;
    }

    it("parks a buffer and returns the reference an app node publishes", async () => {
        const instance = createInstance();

        const reference = await instance.file(Buffer.from("%PDF-1.7 offer"), {
            filename: "offer.pdf",
            contentType: "application/pdf",
        });

        expect(reference).toEqual(expect.objectContaining({
            kind: "appFile",
            app: "pdf.herp.app",
            filename: "offer.pdf",
            contentType: "application/pdf",
            size: 14,
        }));
        expect(reference.path).toMatch(/^\/files\/[0-9a-f]{32}$/);
        expect(reference.token).toHaveLength(64);
        expect(Date.parse(String(reference.expiresAt))).toBeGreaterThan(Date.now());
    });

    it("serves a file parked AFTER the server froze its routing — the real order of events", async () => {
        const instance = createInstance();
        // A node renders long after start: routing is frozen by then.
        await instance.fastify.ready();

        const reference = await instance.file(Buffer.from("%PDF late"), { filename: "offer.pdf" });
        const response = await instance.fastify.inject({
            method: "GET",
            url: reference.path,
            headers: { [APP_FILE_TOKEN_HEADER]: reference.token },
        });

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe("%PDF late");
    });

    it("hands the bytes over when the core presents the token", async () => {
        const instance = createInstance();
        const reference = await instance.file(Buffer.from("%PDF-1.7 offer"), { filename: "offer.pdf" });

        const response = await instance.fastify.inject({
            method: "GET",
            url: reference.path,
            headers: { [APP_FILE_TOKEN_HEADER]: reference.token },
        });

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe("%PDF-1.7 offer");
        expect(response.headers["content-type"]).toBe("application/octet-stream");
    });

    it("keeps the file readable twice — the engine may re-execute a node", async () => {
        const instance = createInstance();
        const reference = await instance.file(Buffer.from("twice"), { filename: "offer.pdf" });
        const fetch = () => instance.fastify.inject({
            method: "GET",
            url: reference.path,
            headers: { [APP_FILE_TOKEN_HEADER]: reference.token },
        });

        expect((await fetch()).statusCode).toBe(200);
        expect((await fetch()).body).toBe("twice");
    });

    it("answers a wrong token and an unknown id alike", async () => {
        const instance = createInstance();
        const reference = await instance.file(Buffer.from("secret"), { filename: "offer.pdf" });

        const wrongToken = await instance.fastify.inject({
            method: "GET",
            url: reference.path,
            headers: { [APP_FILE_TOKEN_HEADER]: "f".repeat(64) },
        });
        const unknownId = await instance.fastify.inject({
            method: "GET",
            url: "/files/" + "a".repeat(32),
            headers: { [APP_FILE_TOKEN_HEADER]: reference.token },
        });
        const noToken = await instance.fastify.inject({ method: "GET", url: reference.path });

        expect(wrongToken.statusCode).toBe(404);
        expect(unknownId.statusCode).toBe(404);
        expect(noToken.statusCode).toBe(404);
    });

    it("refuses a park whose fetch window has passed", async () => {
        const instance = createInstance();
        const reference = await instance.file(Buffer.from("stale"), { filename: "offer.pdf", ttlMs: -1 });

        const response = await instance.fastify.inject({
            method: "GET",
            url: reference.path,
            headers: { [APP_FILE_TOKEN_HEADER]: reference.token },
        });

        expect(response.statusCode).toBe(404);
        expect(response.json()).toEqual({ error: "File expired" });
    });
});
