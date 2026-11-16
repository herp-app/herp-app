import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { AddressInfo } from "net";
import type { IAppOwnSettings, IAppSettingsChanged, IAppSettingsDocument, IAppSettingsView } from "herp-types";
import type { IValues } from "../../fields/BaseCollection.js";
import type { IAccount, IApiKeyPair, Method, RolePermission } from "../../../../test/restHarness.js";
import { jest } from "@jest/globals";
import * as Crypto from "crypto";
import * as Fs from "fs";
import * as Http from "http";
import * as Os from "os";
import * as Path from "path";
import * as yaml from "js-yaml";
import nconf from "nconf";
import { APP_SETTINGS_CHANGED_PATH } from "herp-types";
import { CORE_SIGNATURE_ALGORITHM, CORE_SIGNED_HEADERS, coreSigningString, parseSignatureHeader } from "herp-types/utils";
import TestSetup from "../../../../test/TestSetup.js";
import { packageImage, useAppDataPath, useFakeRuntime } from "../../../../test/appsHarness.js";
import {
    SYSTEM_BUNDLE,
    buildRestApp,
    createAccount,
    installViaRest,
    signedInject,
    useSameRealmStructuredClone,
} from "../../../../test/restHarness.js";
import ConfigurationDAO from "../../configurations/ConfigurationDAO.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import { SECRET_COLLECTION } from "../../secrets/LocalSecretStore.js";
import ConfigurationService from "../../configurations/ConfigurationService.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import { getHid } from "../../utils/helper.js";

/**
 * @file Black-box acceptance of app settings on the real REST stack.
 *
 * An app registers over the public route the way the SDK does, and an administrator installs and
 * updates it over REST; a tiny HTTP server plays the app, answers the install read with its
 * manifest (and so its settings block) and takes the handed-over api key. Every assertion is about
 * what a caller sees or what lands in the configuration tree: the configuration DAO writes app
 * records and settings documents into a temporary directory, so "lands in
 * system/apps/<name>.appSettings.yml" is read from disk, and the settings type reads through the
 * real `{{config()}}` substitution, so a read path that would commit environment values is caught.
 * Reading and saving the settings needs the right App settings, which an administrator holds and
 * which can be handed to a role by hand. A secret setting of a managed app lands in the secret store:
 * people only ever see its status, the app reads the value with its own key. An app the core does
 * not run can declare one only while the server config sets `secrets.externalApps`; switched off
 * later, its read leaves the secret out and the secret stays stored. After a save over REST the app gets one call on
 * `/install/settings-changed`, signed with the key it was handed at install, and its body holds only
 * the app and the time.
 */

const SETTINGS_TYPE = "appSettings";
const LITERAL = "{{config(pdf.url)}}";
const RESOLVED = "http://resolved.example:3000";

/** Version 1 of the declared settings, compact as an author writes it in the manifest. */
const SETTINGS_V1 = {
    fields: {
        title: { fieldType: "string" },
        retries: { fieldType: "number", defaultValue: 3 },
        url: { fieldType: "string", optional: true },
        endpoints: {
            fieldType: "multiple",
            optional: true,
            items: {
                fieldType: "document",
                fields: {
                    path: { fieldType: "string" },
                    note: { fieldType: "string", optional: true },
                },
            },
        },
    },
};

/** Version 2: drops `url`, adds `color` with a default. */
const SETTINGS_V2 = {
    fields: {
        title: SETTINGS_V1.fields.title,
        retries: SETTINGS_V1.fields.retries,
        color: { fieldType: "string", optional: true, defaultValue: "blue" },
        endpoints: SETTINGS_V1.fields.endpoints,
    },
};

/** A settings schema as a registration could claim one — never taken over. */
const CLAIMED_SCHEMA = { fields: { claimed: { fieldType: "string", optional: true } } };

/** What the core hands an app it does not run at install (POST <app>/install). */
interface IHandedOver {
    installed: boolean;
    user: string;
    apiKey: string;
    apiSecret: string;
}

/** An app as the settings routes and files name it. */
interface IAppRef {
    name: string;
    hid: string;
}

/** An app the core does not run, played by an HTTP server that answers the install calls. */
interface IFakeApp extends IAppRef {
    port: number;
    server: Http.Server;
    /** The version its manifest and registration name. */
    version: string;
    /** The settings block of its manifest. */
    settings: unknown;
    handedOver?: IHandedOver;
    /** The settings-changed calls the core sent. */
    settingsChanged: Array<{ url: string; headers: Http.IncomingHttpHeaders; body: string }>;
}

type SettingsItem = Record<string, unknown>;

describe("App settings — acceptance (black box over REST)", () => {

    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    let configDir: string;
    let originalConfigDir: string;
    let fakes: Array<IFakeApp> = [];
    let counter = 0;

    const signed = (key: IApiKeyPair, method: Method, url: string, payload?: Record<string, unknown>): Promise<LightMyRequestResponse> =>
        signedInject(app, key, method, url, payload);
    const settingsUrl = (fake: IAppRef): string => `/api/apps/${fake.hid}/settings`;
    const settingsFile = (fake: IAppRef): string => Path.join(configDir, "system", "apps", `${fake.name}.${SETTINGS_TYPE}.yml`);

    /** Start a server that plays an app: it answers the install read with its manifest and takes the handed-over credentials. */
    async function startFakeApp(): Promise<IFakeApp> {
        counter += 1;
        const fake: IFakeApp = {
            name: `acceptance-app-${counter}`,
            hid: new HerpId("App").toString(),
            port: 0,
            server: Http.createServer(),
            version: "1.0.0",
            settings: SETTINGS_V1,
            settingsChanged: [],
        };
        fake.server.on("request", (request: Http.IncomingMessage, response: Http.ServerResponse) => {
            let body = "";
            request.on("data", (chunk: Buffer) => { body += chunk.toString("utf8"); });
            request.on("end", () => {
                response.setHeader("content-type", "application/json");
                if (request.method === "GET" && request.url === "/install") {
                    const manifest = { name: fake.name, label: `App ${fake.name}`, hid: fake.hid, bundle: SYSTEM_BUNDLE, version: fake.version, settings: fake.settings };
                    response.end(JSON.stringify({ permissions: [], configurations: [], migrations: [], manifest }));
                    return;
                }
                if (request.method === "POST" && request.url === "/install") {
                    fake.handedOver = JSON.parse(body) as IHandedOver;
                }
                if (request.method === "POST" && request.url === APP_SETTINGS_CHANGED_PATH) {
                    fake.settingsChanged.push({ url: request.url, headers: request.headers, body });
                    response.statusCode = 204;
                    response.end();
                    return;
                }
                response.end("{}");
            });
        });
        await new Promise<void>((resolve) => fake.server.listen(0, "127.0.0.1", () => resolve()));
        fake.port = (fake.server.address() as AddressInfo).port;
        fakes.push(fake);
        return fake;
    }

    /** The public registration an app sends on every start, signed with its own key once it has one. */
    function register(fake: IFakeApp, extra: Record<string, unknown> = {}, key?: IApiKeyPair): Promise<LightMyRequestResponse> {
        const payload = {
            _hid: fake.hid,
            label: `App ${fake.name}`,
            name: fake.name,
            type: "app",
            bundle: SYSTEM_BUNDLE,
            host: "127.0.0.1",
            port: fake.port,
            version: fake.version,
            endpoints: [],
            ...extra,
        };
        return key ? signed(key, "POST", "/api/apps/register", payload) : app.inject({ method: "POST", url: "/api/apps/register", payload });
    }

    /** Review and install over REST as the administrator, after the app registered. */
    async function install(appRef: IAppRef): Promise<void> {
        const info = await signed(admin.key, "GET", `/api/apps/install/${appRef.hid}`);
        expect(info.statusCode).toBe(200);
        const installed = await signed(admin.key, "POST", `/api/apps/install/${appRef.hid}`);
        expect({ status: installed.statusCode, body: installed.statusCode === 200 ? "" : installed.body }).toEqual({ status: 200, body: "" });
    }

    /** Register and install over REST as the administrator; answers the api key the app was handed. */
    async function registerAndInstall(fake: IFakeApp): Promise<IApiKeyPair> {
        expect((await register(fake)).statusCode).toBe(200);
        await install(fake);
        const handedOver = fake.handedOver;
        expect(handedOver?.apiKey).toBeTruthy();
        return { keyId: String(handedOver?.apiKey), secret: String(handedOver?.apiSecret) };
    }

    async function view(appRef: IAppRef, key: IApiKeyPair = admin.key): Promise<IAppSettingsView> {
        const response = await signed(key, "GET", settingsUrl(appRef));
        expect(response.statusCode).toBe(200);
        return response.json<IAppSettingsView>();
    }

    /** A save of the whole document: what the view started from, with the given changes. */
    async function save(fake: IAppRef, changes: Record<string, unknown>, from?: IAppSettingsView): Promise<LightMyRequestResponse> {
        const current = from ?? await view(fake);
        return signed(admin.key, "PUT", settingsUrl(fake), { values: { ...current.values, ...changes } });
    }

    function storedText(fake: IAppRef): string | undefined {
        return Fs.existsSync(settingsFile(fake)) ? Fs.readFileSync(settingsFile(fake), "utf8") : undefined;
    }

    function storedDocument(fake: IAppRef): IAppSettingsDocument {
        const text = storedText(fake);
        expect(text).toBeDefined();
        const parsed = yaml.load(text ?? "") as IAppSettingsDocument;
        expect(parsed).toEqual(expect.objectContaining({ type: SETTINGS_TYPE }));
        return parsed;
    }

    /** Every app-record file of the app in the tree — everything under system/apps but its settings document. */
    function recordTexts(fake: IAppRef): Array<string> {
        const directory = Path.join(configDir, "system", "apps");
        return Fs.readdirSync(directory)
            .filter((file) => file.startsWith(`${fake.name}.`) && !file.endsWith(`.${SETTINGS_TYPE}.yml`))
            .map((file) => Fs.readFileSync(Path.join(directory, file), "utf8"));
    }

    /** A deployed (git-pulled) settings document: the values change in the file, then the tree is reloaded. */
    async function deploy(fake: IFakeApp, values: Record<string, unknown>): Promise<void> {
        const deployed = { ...storedDocument(fake) };
        deployed.values = { ...deployed.values, ...values };
        Fs.writeFileSync(settingsFile(fake), yaml.dump(deployed));
        await ConfigurationService.getInstance().loadConfigurations();
    }

    async function ownSettings(key: IApiKeyPair): Promise<IAppOwnSettings> {
        const response = await signed(key, "GET", "/api/apps/self/settings");
        expect(response.statusCode).toBe(200);
        return response.json<IAppOwnSettings>();
    }

    async function createRole(title: string, permissions: Array<RolePermission>): Promise<string> {
        const created = await signed(admin.key, "POST", "/api/content/system/roles", { title, type: "custom", permissions });
        expect(created.statusCode).toBe(200);
        return getHid(created.json<IValues>());
    }

    useSameRealmStructuredClone();

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();

        // App records and settings documents are written for real, into a directory of this spec.
        const dao = ConfigurationDAO.getInstance();
        const internals = dao as unknown as { _configurationDir: string };
        originalConfigDir = internals._configurationDir;
        configDir = Fs.mkdtempSync(Path.join(Os.tmpdir(), "herp-app-settings-acceptance-"));
        internals._configurationDir = configDir;
        await dao.loadConfigurations();
        jest.spyOn(dao, "set").mockImplementation(async (data: IValues, options?: { directory?: string }) => {
            if (["app", "appInstance", SETTINGS_TYPE].includes(String(data.type))) {
                await ConfigurationDAO.prototype.set.call(dao, data, options);
            }
        });
        // Settings documents read through the real `{{config()}}` substitution, as in production.
        const configurations = ConfigurationService.getInstance();
        jest.spyOn(configurations, "getConfigurationsByType").mockImplementation(async (type: string) =>
            type === SETTINGS_TYPE
                ? ConfigurationService.prototype.getConfigurationsByType.call(configurations, type)
                : test.configurations.filter((item) => item.type === type));

        app = await buildRestApp();
    });

    beforeEach(async () => {
        ({ admin } = await installViaRest(app));
    });

    afterEach(async () => {
        for (const fake of fakes) {
            await new Promise<void>((resolve) => fake.server.close(() => resolve()));
        }
        fakes = [];
        nconf.set("configurationValues", undefined);
        await test.afterEach();
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
        (ConfigurationDAO.getInstance() as unknown as { _configurationDir: string })._configurationDir = originalConfigDir;
        Fs.rmSync(configDir, { recursive: true, force: true });
    });

    describe("behind the App settings right", () => {
        it("an administrator reads and saves the settings", async () => {
            const fake = await startFakeApp();
            await registerAndInstall(fake);

            const loaded = await view(fake);
            expect(Object.keys(loaded.schema)).toEqual(expect.arrayContaining(["title", "retries", "url", "endpoints"]));
            expect(loaded.values.retries).toBe(3);

            const saved = await save(fake, { title: "Saved by admin" }, loaded);
            expect(saved.statusCode).toBe(200);
            expect(saved.json<IAppSettingsView>().values.title).toBe("Saved by admin");
            expect((await view(fake)).values.title).toBe("Saved by admin");
        });

        it("a person holding App read+install+task+logs but not App settings, and the app's own key get 403 on read and save", async () => {
            const fake = await startFakeApp();
            const appKey = await registerAndInstall(fake);
            expect((await save(fake, { title: "Admin value" })).statusCode).toBe(200);
            const before = storedText(fake);
            const loaded = await view(fake);

            const operatorRole = await createRole("Apps without settings", [{ label: "Apps", type: "allow", schema: "App", actions: ["read", "install", "task", "logs"] }]);
            const operator = await createAccount("operator", [operatorRole], admin.hid);

            for (const [who, key] of [["operator", operator.key], ["the app itself", appKey]] as Array<[string, IApiKeyPair]>) {
                const read = await signed(key, "GET", settingsUrl(fake));
                const write = await signed(key, "PUT", settingsUrl(fake), { values: { ...loaded.values, title: `hacked by ${who}` } });
                expect({ who, read: read.statusCode, write: write.statusCode }).toEqual({ who, read: 403, write: 403 });
                expect(read.body).not.toContain("Admin value");
            }
            expect(storedText(fake)).toBe(before);
        });

        it("a person holding App settings, who is no administrator, reads and saves the settings", async () => {
            const fake = await startFakeApp();
            await registerAndInstall(fake);
            const loaded = await view(fake);

            const settingsRole = await createRole("App settings", [{ label: "Apps", type: "allow", schema: "App", actions: ["settings"] }]);
            const settingsHolder = await createAccount("settingsholder", [settingsRole], admin.hid);

            const read = await signed(settingsHolder.key, "GET", settingsUrl(fake));
            const write = await signed(settingsHolder.key, "PUT", settingsUrl(fake), { values: { ...loaded.values, title: "Saved by the settings holder" } });
            expect({ read: read.statusCode, write: write.statusCode }).toEqual({ read: 200, write: 200 });
            expect((await view(fake)).values.title).toBe("Saved by the settings holder");
        });
    });

    describe("telling the app", () => {
        /** Wait until the core sent the call. The save does not wait for it. */
        async function settingsChangedOf(fake: IFakeApp, count: number): Promise<IFakeApp["settingsChanged"]> {
            const until = Date.now() + 5000;
            while (fake.settingsChanged.length < count && Date.now() < until) {
                await new Promise<void>((resolve) => setTimeout(resolve, 20));
            }
            return fake.settingsChanged;
        }

        it("a save sends the app one call signed with the key it was handed, with only the app and the time", async () => {
            const fake = await startFakeApp();
            const appKey = await registerAndInstall(fake);
            const before = Date.now();

            expect((await save(fake, { title: "Told the app" })).statusCode).toBe(200);

            const calls = await settingsChangedOf(fake, 1);
            expect(calls).toHaveLength(1);
            const [call] = calls;
            const body = JSON.parse(call.body) as IAppSettingsChanged;
            expect(Object.keys(body).sort()).toEqual(["app", "changedAt"]);
            expect(body.app).toBe(fake.hid);
            expect(Date.parse(body.changedAt)).toBeGreaterThanOrEqual(before - 1000);
            expect(call.body).not.toContain("Told the app");

            // The check the SDK runs (packages/herp-app coreSignature): the app's own key id, the
            // HMAC with its own secret over method, path, host and date, and a fresh date.
            const signature = parseSignatureHeader(call.headers.authorization);
            expect(signature).toMatchObject({ keyId: appKey.keyId, algorithm: CORE_SIGNATURE_ALGORITHM, headers: CORE_SIGNED_HEADERS });
            const date = String(call.headers.date);
            expect(Math.abs(Date.now() - Date.parse(date))).toBeLessThan(60_000);
            const text = coreSigningString({ method: "POST", path: call.url, host: String(call.headers.host), date });
            expect(signature?.signature).toBe(Crypto.createHmac("sha256", appKey.secret).update(text).digest("base64"));
        });
    });

    describe("where the values live", () => {
        it("values land in system/apps/<name>.appSettings.yml and never on the app record or in an app answer", async () => {
            const fake = await startFakeApp();
            const appKey = await registerAndInstall(fake);
            const marker = "Value-Marker-7f3a";

            expect((await save(fake, { title: marker, url: "http://pdf-marker:3000" })).statusCode).toBe(200);

            const document = storedDocument(fake);
            expect(document.app).toBe(fake.hid);
            expect(document.values?.title).toBe(marker);
            expect(document.values?.url).toBe("http://pdf-marker:3000");

            const records = recordTexts(fake);
            expect(records.length).toBeGreaterThan(0);
            for (const text of records) {
                expect(text).not.toContain(marker);
                expect(text).not.toContain("pdf-marker");
            }
            const byId = await signed(admin.key, "GET", `/api/apps/${fake.hid}`);
            expect(byId.statusCode).toBe(200);
            expect(byId.body).not.toContain(marker);
            const list = await signed(admin.key, "GET", "/api/apps");
            expect(list.statusCode).toBe(200);
            expect(list.body).not.toContain(marker);
            const reregistered = await register(fake, {}, appKey);
            expect(reregistered.statusCode).toBe(200);
            expect(reregistered.body).not.toContain(marker);
        });
    });

    describe("saving", () => {
        it("a value of the wrong type is rejected and nothing is written", async () => {
            const fake = await startFakeApp();
            await registerAndInstall(fake);
            expect((await save(fake, { title: "valid" })).statusCode).toBe(200);
            const before = storedText(fake);

            const wrong = await save(fake, { title: "valid", retries: "many" });

            expect(wrong.statusCode).toBe(400);
            expect(storedText(fake)).toBe(before);
            expect(storedDocument(fake).values?.retries).not.toBe("many");
        });

        it("deleting the middle item of a list of documents grafts no keys onto its neighbour", async () => {
            const fake = await startFakeApp();
            await registerAndInstall(fake);
            expect((await save(fake, { title: "T", endpoints: [{ path: "/a", note: "A" }, { path: "/b", note: "B" }, { path: "/c" }] })).statusCode).toBe(200);

            const loaded = await view(fake);
            const items = loaded.values.endpoints as Array<SettingsItem>;
            expect((await save(fake, { endpoints: [items[0], items[2]] }, loaded)).statusCode).toBe(200);

            expect(storedDocument(fake).values?.endpoints).toEqual([{ path: "/a", note: "A" }, { path: "/c" }]);
            expect((await view(fake)).values.endpoints).toEqual([{ path: "/a", note: "A" }, { path: "/c" }]);
        });

        it("a literal {{config(x)}} value stays literal in the yml across saves, whether the admin saved it or it was deployed", async () => {
            nconf.set("configurationValues", { "pdf.url": RESOLVED });
            const fake = await startFakeApp();
            await registerAndInstall(fake);

            expect((await save(fake, { title: LITERAL })).statusCode).toBe(200);
            expect(storedDocument(fake).values?.title).toBe(LITERAL);
            await deploy(fake, { url: LITERAL });

            const loaded = await view(fake);
            expect(loaded.values).toMatchObject({ title: LITERAL, url: LITERAL });
            expect((await save(fake, { retries: 5 }, loaded)).statusCode).toBe(200);

            expect(storedDocument(fake).values).toMatchObject({ title: LITERAL, url: LITERAL, retries: 5 });
            expect(storedText(fake)).not.toContain("resolved.example");
        });
    });

    describe("the app's own route", () => {
        it("an installed app reads its own values plus defaults with its api key", async () => {
            const fake = await startFakeApp();
            const key = await registerAndInstall(fake);

            const beforeSave = await signed(key, "GET", "/api/apps/self/settings");
            expect(beforeSave.statusCode).toBe(200);
            expect(beforeSave.json<IAppOwnSettings>().values.retries).toBe(3);

            expect((await save(fake, { title: "Own title" })).statusCode).toBe(200);

            const own = await signed(key, "GET", "/api/apps/self/settings");
            expect(own.statusCode).toBe(200);
            const body = own.json<IAppOwnSettings>();
            expect(body.values.title).toBe("Own title");
            expect(body.values.retries).toBe(3);
            expect(own.headers["cache-control"]).toBe("no-store");
        });

        it("a human administrator's api key is refused on the self route", async () => {
            const fake = await startFakeApp();
            await registerAndInstall(fake);
            expect((await save(fake, { title: "Not for people" })).statusCode).toBe(200);

            const response = await signed(admin.key, "GET", "/api/apps/self/settings");
            expect(response.statusCode).toBe(403);
            expect(response.body).not.toContain("Not for people");
        });

        it("another app's key never reads this app's values — it gets its own", async () => {
            const first = await startFakeApp();
            const second = await startFakeApp();
            await registerAndInstall(first);
            const secondKey = await registerAndInstall(second);
            expect((await save(first, { title: "First-app-secretish" })).statusCode).toBe(200);
            expect((await save(second, { title: "Second-app-own" })).statusCode).toBe(200);

            const response = await signed(secondKey, "GET", "/api/apps/self/settings");
            expect(response.statusCode).toBe(200);
            expect(response.json<IAppOwnSettings>().values.title).toBe("Second-app-own");
            expect(response.body).not.toContain("First-app-secretish");
        });

        it("after an uninstall the app's key no longer reads its settings (401)", async () => {
            const fake = await startFakeApp();
            const key = await registerAndInstall(fake);
            expect((await save(fake, { title: "Before uninstall" })).statusCode).toBe(200);
            expect((await signed(key, "GET", "/api/apps/self/settings")).statusCode).toBe(200);

            expect((await signed(admin.key, "POST", `/api/apps/${fake.hid}/uninstall`)).statusCode).toBe(200);

            const response = await signed(key, "GET", "/api/apps/self/settings");
            expect(response.statusCode).toBe(401);
            expect(response.body).not.toContain("Before uninstall");
        });
    });

    describe("the public registration", () => {
        it("a registration cannot set values, before or after install", async () => {
            const fake = await startFakeApp();
            expect((await register(fake)).statusCode).toBe(200);
            const injected = { values: { title: "Injected" }, settings: { values: { title: "Injected" } }, appSettings: { values: { title: "Injected" } } };
            await register(fake, injected);
            expect(storedText(fake) ?? "").not.toContain("Injected");

            await install(fake);
            expect((await view(fake)).values.title).toBeUndefined();

            expect((await save(fake, { title: "Admin title" })).statusCode).toBe(200);
            await register(fake, injected);

            expect(storedDocument(fake).values?.title).toBe("Admin title");
            expect((await view(fake)).values.title).toBe("Admin title");
        });
    });

    describe("stored values that do not fit, and required ones", () => {
        it("a stored value that does not fit is shown to the admin as stored with its path, and refused to the app until a save repairs it", async () => {
            const fake = await startFakeApp();
            const key = await registerAndInstall(fake);
            expect((await save(fake, { title: "T" })).statusCode).toBe(200);

            await deploy(fake, { endpoints: [{ path: { leaked: "Misfit-Marker" } }] });

            const loaded = await view(fake);
            expect(loaded.error).toMatch(/^endpoints\.0\.path: /);
            expect(loaded.error).not.toContain("Misfit-Marker");
            expect(loaded.values.title).toBe("T");
            expect(loaded.values.endpoints).toEqual([{ path: { leaked: "Misfit-Marker" } }]);

            const refused = await signed(key, "GET", "/api/apps/self/settings");
            expect(refused.statusCode).toBe(400);
            expect(refused.body).toContain("endpoints.0.path");
            expect(refused.body).not.toContain("Misfit-Marker");
            expect(refused.body).not.toContain("\"values\"");

            expect((await save(fake, { endpoints: [{ path: "/repaired" }] }, loaded)).statusCode).toBe(200);
            expect((await view(fake)).error).toBeUndefined();
            expect((await ownSettings(key)).values.endpoints).toEqual([{ path: "/repaired" }]);
        });

        it("a required setting without value or default never blocks the install or the app's read — only a save without it is refused", async () => {
            const fake = await startFakeApp();
            const key = await registerAndInstall(fake);

            const loaded = await view(fake);
            expect(loaded.error).toBeUndefined();
            expect(loaded.values).not.toHaveProperty("title");
            expect((await ownSettings(key)).values).toEqual({ retries: 3 });

            expect((await save(fake, { url: "http://pdf:3000" }, loaded)).statusCode).toBe(400);
            expect(storedText(fake)).toBeUndefined();
        });
    });

    describe("removal", () => {
        it("removing an uninstalled app soft-deletes its settings document with the record", async () => {
            const fake = await startFakeApp();
            await registerAndInstall(fake);
            expect((await save(fake, { title: "Goes with the app" })).statusCode).toBe(200);
            expect((await signed(admin.key, "POST", `/api/apps/${fake.hid}/uninstall`)).statusCode).toBe(200);

            const removed = await signed(admin.key, "DELETE", `/api/apps/${fake.hid}`);
            expect(removed.statusCode).toBe(200);

            expect(storedDocument(fake).deleted).toBe(true);
        });
    });

    describe("the schema comes from the package, never from a registration", () => {
        const runtime = useFakeRuntime();
        const dataPath = useAppDataPath();

        /** The key the install wrote into the managed app's mounted configuration. */
        function mountedKey(): IApiKeyPair {
            const [folder] = Fs.readdirSync(dataPath());
            const config = JSON.parse(Fs.readFileSync(Path.join(dataPath(), folder, "configuration", "config.json"), "utf8")) as { app: { connection: { apiKey: string; apiSecret: string } } };
            return { keyId: config.app.connection.apiKey, secret: config.app.connection.apiSecret };
        }

        it("a managed app gets its schema from the image at install; a registration claiming one changes nothing", async () => {
            counter += 1;
            const managed: IAppRef = { name: `managed-app-${counter}`, hid: new HerpId("App").toString() };
            const image = `ghcr.io/acme/${managed.name}:1.0.0`;
            packageImage(runtime(), { name: managed.name, label: `Managed ${managed.name}`, hid: managed.hid, bundle: SYSTEM_BUNDLE, version: "1.0.0", settings: SETTINGS_V1 }, {}, image);

            expect((await signed(admin.key, "POST", "/api/apps/managed", { image, name: managed.name })).statusCode).toBe(200);
            const deadline = Date.now() + 10_000;
            while ((await signed(admin.key, "GET", `/api/apps/${managed.hid}`)).statusCode !== 200 && Date.now() < deadline) {
                await new Promise((resolve) => setTimeout(resolve, 25));
            }
            expect((await view(managed)).schema).toEqual({});

            await install(managed);
            const installed = await view(managed);
            expect(Object.keys(installed.schema)).toEqual(expect.arrayContaining(["title", "retries", "url", "endpoints"]));

            const claim = {
                _hid: managed.hid,
                label: `Managed ${managed.name}`,
                name: managed.name,
                type: "app",
                bundle: SYSTEM_BUNDLE,
                version: "1.0.0",
                endpoints: [],
                settingsSchema: CLAIMED_SCHEMA,
            };
            // Installed, the app may only register again with its own key.
            expect((await app.inject({ method: "POST", url: "/api/apps/register", payload: claim })).statusCode).toBe(401);
            const registered = await signed(mountedKey(), "POST", "/api/apps/register", claim);
            expect(registered.statusCode).toBe(200);
            expect((await view(managed)).schema).toEqual(installed.schema);
        });

        describe("secret settings", () => {
            const SECRET_SETTINGS = {
                fields: {
                    share: { fieldType: "string", optional: true },
                    password: { fieldType: "secret", optional: true },
                },
            };
            let keyring: string;

            beforeEach(() => {
                keyring = Fs.mkdtempSync(Path.join(Os.tmpdir(), "herp-app-settings-secrets-"));
                nconf.set("secrets", { keyPath: Path.join(keyring, "keyring.json") });
            });

            afterEach(async () => {
                nconf.set("secrets", undefined);
                Fs.rmSync(keyring, { recursive: true, force: true });
                await MongoAdapter.getInstance().getNativeDb().collection(SECRET_COLLECTION).deleteMany({});
            });

            it("a managed app's secret setting goes to the secret store: people see its status, only the app reads the value", async () => {
                counter += 1;
                const managed: IAppRef = { name: `secret-app-${counter}`, hid: new HerpId("App").toString() };
                const image = `ghcr.io/acme/${managed.name}:1.0.0`;
                packageImage(runtime(), { name: managed.name, label: `Managed ${managed.name}`, hid: managed.hid, bundle: SYSTEM_BUNDLE, version: "1.0.0", settings: SECRET_SETTINGS }, {}, image);
                expect((await signed(admin.key, "POST", "/api/apps/managed", { image, name: managed.name })).statusCode).toBe(200);
                const deadline = Date.now() + 10_000;
                while ((await signed(admin.key, "GET", `/api/apps/${managed.hid}`)).statusCode !== 200 && Date.now() < deadline) {
                    await new Promise((resolve) => setTimeout(resolve, 25));
                }
                await install(managed);

                const saved = await signed(admin.key, "PUT", settingsUrl(managed), { values: { share: "files", password: { $secret: "set", value: "hunter2" } } });
                expect(saved.statusCode).toBe(200);
                expect(saved.body).not.toContain("hunter2");
                expect(saved.json<IAppSettingsView>().values).toEqual({ share: "files", password: { $secretStatus: "set" } });
                expect(storedText(managed)).not.toContain("hunter2");
                expect(recordTexts(managed).join("\n")).not.toContain("hunter2");
                const read = await signed(admin.key, "GET", settingsUrl(managed));
                expect(read.body).not.toContain("hunter2");
                expect(read.json<IAppSettingsView>().values.password).toEqual({ $secretStatus: "set" });

                expect((await ownSettings(mountedKey())).values).toEqual({ share: "files", password: "hunter2" });
                // The admin's own key on the self route is no app.
                expect((await signed(admin.key, "GET", "/api/apps/self/settings")).statusCode).toBe(403);

                // A save of the form as it was read keeps the secret.
                expect((await save(managed, { share: "other" })).statusCode).toBe(200);
                expect((await ownSettings(mountedKey())).values).toEqual({ share: "other", password: "hunter2" });
            });

            it("an app the core does not run cannot declare a secret setting: its install is refused, naming the switch", async () => {
                const fake = await startFakeApp();
                fake.settings = SECRET_SETTINGS;
                expect((await register(fake)).statusCode).toBe(200);
                expect((await signed(admin.key, "GET", `/api/apps/install/${fake.hid}`)).statusCode).toBe(200);

                const installed = await signed(admin.key, "POST", `/api/apps/install/${fake.hid}`);
                expect(installed.statusCode).toBe(400);
                expect(installed.body).toContain("only an app the core runs (a managed app) can have secret settings, unless the server config sets secrets.externalApps to true");
            });

            it("an app the core does not run has secret settings while secrets.externalApps is on; switched off, its read leaves them out", async () => {
                nconf.set("secrets", { keyPath: Path.join(keyring, "keyring.json"), externalApps: true });
                const fake = await startFakeApp();
                fake.settings = SECRET_SETTINGS;
                const key = await registerAndInstall(fake);

                const saved = await signed(admin.key, "PUT", settingsUrl(fake), { values: { share: "files", password: { $secret: "set", value: "hunter2" } } });
                expect(saved.statusCode).toBe(200);
                expect(saved.body).not.toContain("hunter2");
                expect(storedText(fake)).not.toContain("hunter2");
                expect((await ownSettings(key)).values).toEqual({ share: "files", password: "hunter2" });

                nconf.set("secrets", { keyPath: Path.join(keyring, "keyring.json") });
                expect((await ownSettings(key)).values).toEqual({ share: "files" });
                const refused = await signed(admin.key, "PUT", settingsUrl(fake), { values: { share: "files", password: { $secret: "set", value: "other" } } });
                expect(refused.statusCode).toBe(400);
                expect(refused.body).toContain("secrets.externalApps");

                nconf.set("secrets", { keyPath: Path.join(keyring, "keyring.json"), externalApps: true });
                expect((await ownSettings(key)).values).toEqual({ share: "files", password: "hunter2" });
            });
        });

        it("an external app's update takes the schema its endpoint's manifest declares; the new version's registration alone changes nothing", async () => {
            const fake = await startFakeApp();
            const key = await registerAndInstall(fake);
            expect((await save(fake, { title: "T", url: "http://dropped:1" })).statusCode).toBe(200);
            const before = await view(fake);

            fake.version = "2.0.0";
            fake.settings = SETTINGS_V2;
            expect((await register(fake, { settingsSchema: CLAIMED_SCHEMA }, key)).statusCode).toBe(200);
            expect((await view(fake)).schema).toEqual(before.schema);

            expect((await signed(admin.key, "GET", `/api/apps/${fake.hid}/update/review`)).statusCode).toBe(200);
            const updated = await signed(admin.key, "POST", `/api/apps/${fake.hid}/update`);
            expect({ status: updated.statusCode, body: updated.statusCode === 200 ? "" : updated.body }).toEqual({ status: 200, body: "" });

            const after = await view(fake);
            expect(Object.keys(after.schema)).toEqual(["title", "retries", "color", "endpoints"]);
            expect(after.values).toEqual({ title: "T", retries: 3, color: "blue" });
            expect((await ownSettings(key)).values).toEqual({ title: "T", retries: 3, color: "blue" });
        });
    });
});
