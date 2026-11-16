import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import axios, { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import * as Crypto from "crypto";
import * as Fs from "fs";
import * as Os from "os";
import * as Path from "path";
import type { IApp, IAppInstallationData, IAppOwnSettings, IAppSettingsChanged } from "herp-types";
import { APP_SETTINGS_CHANGED_PATH } from "herp-types";
import { coreSignatureHeader, coreSigningString } from "herp-types/utils";
import HerpConnect from "herp-connect";
import HerpApp, { AppSettingsError, HerpAppInstance } from "./HerpApp.js";

/**
 * @file Specs of `app.settings()`: the app reads its own settings from the core with its api key,
 * fresh on every call and past the connector's GET cache, the secret values only handed to the
 * caller and never written to config.json. A read that does not work fails with an
 * AppSettingsError: no credentials yet or a 401 is `notInstalled`, a 403
 * `refused`, a 400 `invalid` with the core's message as it is, anything else `failed`. A read asks
 * the core once: the core marks the app installed before the app first runs, so there is nothing to
 * wait for, and the message of a 401 does not ask to read again. The type parameter also takes an
 * interface, not only a type alias. HerpApp hands
 * `settings()` and `onSettingsChanged()` on to its running app, so a handler set on HerpApp runs
 * on the core's signed call.
 *
 * The http layer is mocked at axios, below the real connector, so the cache and the signing are
 * the ones an app runs with.
 */

/** Settings declared as an interface: it has no index signature, the type parameter must take it. */
interface ShareSettings {
    share: string;
}

/** The message the core really sends for stored settings that do not fit (AppSettingsService.read). */
const CORE_MISFIT_MESSAGE = "The stored settings do not fit the settings schema (share: is required) — an administrator has to save them again";

const CONNECTION = { apiKey: "key", apiSecret: "secret", host: "http://localhost", port: 5050, routePrefix: "/api" };
const SETTINGS_URL = "http://localhost:5050/api/apps/self/settings";

/** An answer of the core as axios hands it over. */
function answer(data: IAppOwnSettings): AxiosResponse<IAppOwnSettings> {
    return { data, status: 200, statusText: "OK", headers: {}, config: { headers: new AxiosHeaders() } };
}

/** A refusal of the core as axios throws it. */
function refusal(status: number, data: Record<string, unknown>): AxiosError {
    const config = { headers: new AxiosHeaders() };
    return new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", config, undefined, {
        data, status, statusText: "", headers: {}, config,
    });
}

describe("app.settings()", () => {

    let getSpy: jest.SpiedFunction<typeof axios.get>;

    beforeEach(() => {
        getSpy = jest.spyOn(axios, "get");
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    function createInstance(apiKey = CONNECTION.apiKey) {
        // The connector caches GETs, like the one HerpApp builds.
        const connector = new HerpConnect({ ...CONNECTION, apiKey });
        const config = { _hid: "App.6af9ae522142ce7a21c34433", type: "app", bundle: "spec", name: "smb", port: 4999, version: "1.0.0" } as unknown as IApp;
        return { instance: new HerpAppInstance(connector, config, {} as IAppInstallationData), connector };
    }

    it("reads the values with the plain secrets, signed with the app's key", async () => {
        getSpy.mockResolvedValueOnce(answer({ values: { share: "scans", password: "hunter2" } }));
        const { instance } = createInstance();

        expect(await instance.settings<{ share: string; password: string }>()).toEqual({ share: "scans", password: "hunter2" });
        expect(getSpy).toHaveBeenCalledTimes(1);
        const [url, options] = getSpy.mock.calls[0];
        expect(url).toBe(SETTINGS_URL);
        expect(String(options?.headers?.Authorization)).toContain('keyId="key"');
    });

    // An admin can save new settings while the app runs. There is no event for it, so every read
    // goes to the core, and the answer with its secrets never waits in the cache for anyone else.
    it("reads fresh on every call and leaves nothing in the connector's cache", async () => {
        getSpy
            .mockResolvedValueOnce(answer({ values: { password: "hunter2" } }))
            .mockResolvedValueOnce(answer({ values: { password: "changed" } }))
            .mockResolvedValueOnce(answer({ values: {} }));
        const { instance, connector } = createInstance();

        expect(await instance.settings()).toEqual({ password: "hunter2" });
        expect(await instance.settings()).toEqual({ password: "changed" });
        await connector.rest.get("/apps/self/settings");

        expect(getSpy).toHaveBeenCalledTimes(3);
    });

    it("is notInstalled without asking the core while the app has no credentials", async () => {
        const { instance } = createInstance("");

        const error = await instance.settings().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(AppSettingsError);
        expect((error as AppSettingsError).reason).toBe("notInstalled");
        expect(getSpy).not.toHaveBeenCalled();
    });

    // The key is not one the core takes for an installed app, for example after an uninstall.
    it("is notInstalled when the core answers 401", async () => {
        getSpy.mockRejectedValueOnce(refusal(401, { reason: "notInstalled" }));

        const error = await createInstance().instance.settings().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(AppSettingsError);
        expect((error as AppSettingsError).reason).toBe("notInstalled");
        expect((error as AppSettingsError).status).toBe(401);
        // Reading again does not help, so the message does not ask for it.
        expect((error as AppSettingsError).message).toBe("The core does not know this app as installed, for example after an uninstall.");
    });

    it("is refused when the core answers 403", async () => {
        getSpy.mockRejectedValueOnce(refusal(403, { reason: "identity" }));

        const error = await createInstance().instance.settings().catch((e: unknown) => e);
        expect((error as AppSettingsError).reason).toBe("refused");
        expect((error as AppSettingsError).status).toBe(403);
    });

    // The core's message already says what is wrong and who has to fix it, so it goes out as it is.
    it("is invalid with the core's message as it is when the stored settings do not fit the schema", async () => {
        getSpy.mockRejectedValueOnce(refusal(400, { message: CORE_MISFIT_MESSAGE, readableOnUi: false }));

        const error = await createInstance().instance.settings().catch((e: unknown) => e);
        expect((error as AppSettingsError).reason).toBe("invalid");
        expect((error as AppSettingsError).message).toBe(CORE_MISFIT_MESSAGE);
    });

    it("takes an interface as the type of the settings", async () => {
        getSpy.mockResolvedValueOnce(answer({ values: { share: "scans" } }));

        const settings: ShareSettings = await createInstance().instance.settings<ShareSettings>();
        expect(settings.share).toBe("scans");
    });

    it("failed when the core cannot be reached or breaks", async () => {
        getSpy
            .mockRejectedValueOnce(refusal(503, { message: "down" }))
            .mockRejectedValueOnce(new AxiosError("connect ECONNREFUSED", "ECONNREFUSED"));
        const { instance } = createInstance();

        const broken = await instance.settings().catch((e: unknown) => e);
        expect((broken as AppSettingsError).reason).toBe("failed");
        expect((broken as AppSettingsError).status).toBe(503);

        const unreachable = await instance.settings().catch((e: unknown) => e);
        expect((unreachable as AppSettingsError).reason).toBe("failed");
        expect((unreachable as AppSettingsError).status).toBeUndefined();
    });
});

// The core marks the app installed before it hands over the credentials and before it starts the
// container. So a 401 is a real "not installed", and the read does not wait or ask again.
describe("app.settings() at the first boot", () => {

    let getSpy: jest.SpiedFunction<typeof axios.get>;

    beforeEach(() => {
        jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
        getSpy = jest.spyOn(axios, "get");
    });

    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    it("asks the core once and fails at once on a 401", async () => {
        getSpy
            .mockRejectedValueOnce(refusal(401, { reason: "notInstalled" }))
            .mockResolvedValueOnce(answer({ values: { share: "scans" } }));
        const connector = new HerpConnect(CONNECTION);
        const config = { _hid: "App.6af9ae522142ce7a21c34433", type: "app", bundle: "spec", name: "smb", port: 4999, version: "1.0.0" } as unknown as IApp;
        const instance = new HerpAppInstance(connector, config, {} as IAppInstallationData);

        let settled = false;
        const read = instance.settings()
            .catch((e: unknown) => e)
            .finally(() => { settled = true; });
        await jest.advanceTimersByTimeAsync(0);

        expect(settled).toBe(true);
        const error = await read;
        expect(error).toBeInstanceOf(AppSettingsError);
        expect((error as AppSettingsError).reason).toBe("notInstalled");
        expect(getSpy).toHaveBeenCalledTimes(1);
    });
});

describe("HerpApp.settings() and onSettingsChanged()", () => {

    const directories: Array<string> = [];

    afterEach(() => {
        jest.restoreAllMocks();
        for (const directory of directories.splice(0)) {
            Fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    function appFolder(): string {
        const workdir = Fs.mkdtempSync(Path.join(Os.tmpdir(), "herp-app-settings-"));
        directories.push(workdir);
        Fs.writeFileSync(Path.join(workdir, "manifest.yml"), [
            "name: smb",
            "label: SMB",
            "hid: App.6af9ae522142ce7a21c34433",
            "bundle: Bundle.6af9ae522142ce7a21c34434",
            "version: 1.0.0",
        ].join("\n"));
        return workdir;
    }

    // The configuration's save() writes config.json. A secret must never end up there, also not
    // when the app saves its configuration right after it read its settings.
    it("hands the values to the caller only and never to the configuration", async () => {
        const workdir = appFolder();
        const app = new HerpApp({ workdir, cache: { enabled: false } });
        app.connector.config.apiKey = "key";
        app.connector.config.apiSecret = "secret";
        jest.spyOn(axios, "get").mockResolvedValueOnce(answer({ values: { password: "hunter2" } }));

        expect(await app.settings<{ password: string }>()).toEqual({ password: "hunter2" });

        app.configuration.save();
        expect(JSON.stringify(app.configuration.get())).not.toContain("hunter2");
        const files = Fs.readdirSync(workdir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
        for (const file of files) {
            expect(Fs.readFileSync(Path.join(file.parentPath, file.name), "utf8")).not.toContain("hunter2");
        }
    });

    it("runs a handler set with onSettingsChanged on the core's signed call", async () => {
        const app = new HerpApp({ workdir: appFolder(), cache: { enabled: false } });
        app.connector.config.apiKey = "657b2407a7c3fb2008e1c2aa";
        app.connector.config.apiSecret = "secret";
        const events: Array<IAppSettingsChanged> = [];
        app.onSettingsChanged((event) => { events.push(event); });

        const host = "smb:6100";
        const date = new Date().toUTCString();
        const text = coreSigningString({ method: "POST", path: APP_SETTINGS_CHANGED_PATH, host, date });
        const signature = Crypto.createHmac("sha256", "secret").update(text).digest("base64");
        const body: IAppSettingsChanged = { app: "App.6af9ae522142ce7a21c34433", changedAt: "2026-11-15T20:00:00.000Z" };
        const answer = await app.app.fastify.inject({
            method: "POST",
            url: APP_SETTINGS_CHANGED_PATH,
            headers: { host, date, authorization: coreSignatureHeader({ keyId: "657b2407a7c3fb2008e1c2aa", signature }) },
            payload: body,
        });
        await new Promise<void>((resolve) => setImmediate(resolve));

        expect(answer.statusCode).toBe(204);
        expect(events).toEqual([body]);
    });
});
