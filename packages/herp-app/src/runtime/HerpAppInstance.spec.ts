import { describe, expect, it } from "@jest/globals";
import type { IApp, IAppDocsDelivery, IAppInstallationData, IAppOwnSettings, IAppSettingsChanged } from "herp-types";
import type HerpConnect from "herp-connect";
import * as Crypto from "crypto";
import { APP_SETTINGS_CHANGED_PATH } from "herp-types";
import { coreSignatureHeader, coreSigningString } from "herp-types/utils";
import HerpAppInstance from "./HerpAppInstance.js";

/**
 * @file Specs of the two listeners of an app and what separates them, of the readme and
 * documentation route `GET /install/docs` on the core-facing one, of `app.settings()`, which
 * reads the app's own settings fresh from the core and keeps none of them, and of the signed call
 * `POST /install/settings-changed` the core sends after an admin saved them (`onSettingsChanged`).
 *
 * The two listeners, and what separates them.
 *
 * The core-facing server carries `/install` — it hands over credentials and takes them without
 * authenticating, because only the core's network reaches it. An app that also serves the outside
 * (a backup client, a WebDAV mount) has that port published by an operator, so the outside surface
 * lives on a second server instead. These tests hold that line: nothing of the SDK's own on the
 * public one, and no public listener at all for an app that registered nothing on it.
 */
describe("HerpAppInstance listeners", () => {

    function createInstance(docs?: IAppDocsDelivery) {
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

        return new HerpAppInstance(connector, config, {} as IAppInstallationData, 5001, docs);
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


    // Under /install and not /docs: the gateway app serves its own GET /docs, and fastify stops at
    // boot on a route that is there twice. The core's ui proxy blocks /install/* already.
    it("answers the readme and the docs on GET /install/docs, only on the core-facing listener", async () => {
        const docs: IAppDocsDelivery = { readme: { name: "Readme.md", content: "# Backup" }, pages: [{ name: "index.md", content: "# Start" }], images: [] };
        const instance = createInstance(docs);

        const answer = await instance.fastify.inject({ method: "GET", url: "/install/docs" });
        expect(answer.statusCode).toBe(200);
        expect(answer.json()).toEqual(docs);

        expect((await instance.publicFastify.inject({ method: "GET", url: "/install/docs" })).statusCode).toBe(404);
    });

    it("answers empty docs when the app ships none", async () => {
        const answer = await createInstance().fastify.inject({ method: "GET", url: "/install/docs" });
        expect(answer.json()).toEqual({ images: [] });
    });

    it("leaves GET /docs to the app", async () => {
        const instance = createInstance();
        instance.fastify.get("/docs", (req, res) => res.send("own docs page"));

        const page = await instance.fastify.inject({ method: "GET", url: "/docs" });
        expect(page.statusCode).toBe(200);
        expect(page.body).toBe("own docs page");
    });
});

/**
 * `app.settings()`: what an admin set for the app in herp, secret values in plain. Read from the core
 * on every call and handed to the caller only, so a value never lands in config.json.
 */
describe("HerpAppInstance settings", () => {

    function createInstance(answers: Array<IAppOwnSettings>) {
        const paths: string[] = [];
        const connector = {
            config: { apiKey: "key", apiSecret: "secret" },
            rest: {
                get: async (path: string) => {
                    paths.push(path);
                    return { data: answers[paths.length - 1], status: 200 };
                },
            },
        } as unknown as HerpConnect;
        const config = { _hid: "App.6af9ae522142ce7a21c34433", type: "app", bundle: "spec", name: "smb", port: 4999, version: "1.0.0" } as unknown as IApp;
        return { instance: new HerpAppInstance(connector, config, {} as IAppInstallationData), connector, config, paths };
    }

    it("reads the app's own settings from the core on every call and keeps none of them", async () => {
        const { instance, connector, config, paths } = createInstance([
            { values: { share: "scans", password: "hunter2" } },
            { values: { share: "scans", password: "changed" } },
        ]);

        expect(await instance.settings()).toEqual({ share: "scans", password: "hunter2" });
        expect(await instance.settings<{ share: string; password: string }>()).toEqual({ share: "scans", password: "changed" });
        expect(paths).toEqual(["/apps/self/settings", "/apps/self/settings"]);
        expect(JSON.stringify([connector.config, config, instance.config])).not.toMatch(/hunter2|changed/);
    });
});


/**
 * `POST /install/settings-changed`: the core says an admin saved the settings. The call is signed with
 * the app's own api key, so only a call the core signed reaches the handler. It carries no value: the
 * handler reads them with `app.settings()`.
 */
describe("HerpAppInstance settings changed", () => {

    const KEY = "657b2407a7c3fb2008e1c2aa";
    const SECRET = "app-secret";
    const HOST = "pdf:6100";
    const BODY: IAppSettingsChanged = { app: "App.6af9ae522142ce7a21c34433", changedAt: "2026-11-15T20:00:00.000Z" };

    function createInstance(credentials = { apiKey: KEY, apiSecret: SECRET }) {
        const connector = { config: credentials } as unknown as HerpConnect;
        const config = { _hid: BODY.app, type: "app", bundle: "spec", name: "pdf", port: 6100, version: "1.0.0" } as unknown as IApp;
        return new HerpAppInstance(connector, config, {} as IAppInstallationData);
    }

    /** The headers the core sends, signed like the core signs them. */
    function signed(options: { keyId?: string; secret?: string; date?: Date } = {}): Record<string, string> {
        const date = (options.date ?? new Date()).toUTCString();
        const text = coreSigningString({ method: "POST", path: APP_SETTINGS_CHANGED_PATH, host: HOST, date });
        const signature = Crypto.createHmac("sha256", options.secret ?? SECRET).update(text).digest("base64");
        return { host: HOST, date, authorization: coreSignatureHeader({ keyId: options.keyId ?? KEY, signature }) };
    }

    function post(instance: HerpAppInstance, headers: Record<string, string>) {
        return instance.fastify.inject({ method: "POST", url: APP_SETTINGS_CHANGED_PATH, headers, payload: BODY });
    }

    /** Lets a handler that runs after the answer finish. */
    const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

    it("calls the handler with what the core sent when the core signed the call", async () => {
        const instance = createInstance();
        const events: Array<IAppSettingsChanged> = [];
        instance.onSettingsChanged((event) => { events.push(event); });

        const answer = await post(instance, signed());
        await settle();

        expect(answer.statusCode).toBe(204);
        expect(events).toEqual([BODY]);
    });

    it("refuses a call without a valid signature and calls no handler", async () => {
        const instance = createInstance();
        const events: Array<IAppSettingsChanged> = [];
        instance.onSettingsChanged((event) => { events.push(event); });

        const refused = [
            { host: HOST, date: new Date().toUTCString() },
            signed({ secret: "someone-else" }),
            signed({ keyId: "aaaaaaaaaaaaaaaaaaaaaaaa" }),
            // Sent again long after the core signed it.
            signed({ date: new Date(Date.now() - 10 * 60 * 1000) }),
            { ...signed(), host: "other:6100" },
            { ...signed(), date: "not a date" },
        ];
        for (const headers of refused) {
            expect((await post(instance, headers)).statusCode).toBe(401);
        }
        await settle();
        expect(events).toEqual([]);
    });

    // An HMAC with an empty secret is easy to make for anyone. So a key without a secret takes
    // no call, also one signed with that key and an empty secret.
    it("refuses every call while the app has no secret yet", async () => {
        const noSecret = createInstance({ apiKey: KEY, apiSecret: "" });
        expect((await post(noSecret, signed({ keyId: KEY, secret: "" }))).statusCode).toBe(401);

        const connector = { config: { apiKey: KEY } } as unknown as HerpConnect;
        const config = { _hid: BODY.app, type: "app", bundle: "spec", name: "pdf", port: 6100, version: "1.0.0" } as unknown as IApp;
        const undefinedSecret = new HerpAppInstance(connector, config, {} as IAppInstallationData);
        expect((await post(undefinedSecret, signed({ keyId: KEY, secret: "" }))).statusCode).toBe(401);
    });

    it("answers a signed call also without a handler, or when the handler fails", async () => {
        expect((await post(createInstance(), signed())).statusCode).toBe(204);

        const instance = createInstance();
        const done: Array<string> = [];
        instance.onSettingsChanged(async () => { throw new Error("samba config not writable"); });
        instance.onSettingsChanged(() => { done.push("second"); });

        expect((await post(instance, signed())).statusCode).toBe(204);
        await settle();
        expect(done).toEqual(["second"]);
    });

    it("is not on the public listener", async () => {
        const instance = createInstance();
        instance.publicFastify.get("/clients/me", (req, res) => res.send({ ok: true }));
        const answer = await instance.publicFastify.inject({ method: "POST", url: APP_SETTINGS_CHANGED_PATH, headers: signed(), payload: BODY });
        expect(answer.statusCode).toBe(404);
    });
});
