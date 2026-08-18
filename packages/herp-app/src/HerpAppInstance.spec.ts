import { describe, expect, it } from "@jest/globals";
import type { IApp, IAppInstallationData } from "herp-types";
import type HerpConnect from "herp-connect";
import HerpAppInstance from "./HerpAppInstance.js";

/**
 * The two listeners, and what separates them.
 *
 * The core-facing server carries `/install` — it hands over credentials and takes them without
 * authenticating, because only the core's network reaches it. An app that also serves the outside
 * (a backup client, a WebDAV mount) has that port published by an operator, so the outside surface
 * lives on a second server instead. These tests hold that line: nothing of the SDK's own on the
 * public one, and no public listener at all for an app that registered nothing on it.
 */
describe("HerpAppInstance listeners", () => {

    function createInstance() {
        const connector = {
            rest: { post: async () => ({ data: {}, status: 200 }) },
        } as unknown as HerpConnect;
        const config: IApp = {
            _hid: "App.657b2407a7c3fb2008e1c2aa",
            type: "app",
            bundle: "spec",
            name: "backup",
            label: "Backup",
            host: "http://localhost",
            port: 4999,
            version: "1.0.0",
        } as unknown as IApp;

        return new HerpAppInstance(connector, config, {} as IAppInstallationData, 5001);
    }


    it("has no public listener until the app asks for one", () => {
        const instance = createInstance();

        expect(instance.hasPublicRoutes).toBe(false);

        instance.publicFastify.get("/clients/me", (req, res) => res.send({ ok: true }));

        expect(instance.hasPublicRoutes).toBe(true);
    });


    // The whole reason the second server exists: publishing the client API must not publish the
    // credential handover with it.
    it("keeps install and health off the public listener", async () => {
        const instance = createInstance();
        instance.publicFastify.post("/clients/enroll", (req, res) => res.send({ enrolled: true }));

        const enroll = await instance.publicFastify.inject({ method: "POST", url: "/clients/enroll" });
        expect(enroll.statusCode).toBe(200);

        for (const url of ["/install", "/health"]) {
            expect((await instance.publicFastify.inject({ method: "GET", url })).statusCode).toBe(404);
        }
        expect((await instance.publicFastify.inject({ method: "POST", url: "/install" })).statusCode).toBe(404);
    });


    // …and the other direction: what the app serves the outside is not reachable on the port the
    // core talks to, so publishing nothing keeps it unreachable.
    it("keeps the public routes off the core-facing listener", async () => {
        const instance = createInstance();
        instance.publicFastify.post("/clients/enroll", (req, res) => res.send({ enrolled: true }));

        expect((await instance.fastify.inject({ method: "POST", url: "/clients/enroll" })).statusCode).toBe(404);
        expect((await instance.fastify.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    });
});
