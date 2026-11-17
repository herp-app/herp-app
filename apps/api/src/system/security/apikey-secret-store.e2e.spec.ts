import { jest } from "@jest/globals";
import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";
import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IApiKeyPair } from "../../../test/restHarness.js";
import nconf from "nconf";
import { contentTypeOf, hidHex, toHid } from "herp-types";
import TestSetup from "../../../test/TestSetup.js";
import { apiKeyHid, buildRestApp, createApiKey, installViaRest, signedInject, useSameRealmStructuredClone } from "../../../test/restHarness.js";
import SocketService from "../../api/websocket/SocketService.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import { setSearchEngine } from "../search/SearchEngineFactory.js";
import SecretService from "../secrets/SecretService.js";
import { SECRET_COLLECTION, SECRET_KEYRING_COLLECTION } from "../secrets/LocalSecretStore.js";
import { reconcileApiKeySecrets } from "../secrets/apiKeySecrets.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";

/**
 * @file End-to-end tests of api key secrets in the secret store, over the real REST stack: without
 * a keyring a key keeps its secret in its record and signs as before; the boot reconcile moves it
 * into the store; a key created with a keyring is stored there right away, revealed once in the
 * create response, and signs from the store; a lost keyring makes such a key fail. Editing a key
 * keeps its secret, and the boot never overwrites a secret that is already in the store. When the
 * store cannot read that secret, the record keeps its secret too, and the key keeps signing.
 */

// Content writes announce themselves on the websocket bus; no socket server runs here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

describe("Api key secrets in the secret store", () => {

    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: { hid: string, key: IApiKeyPair };
    let root: string;
    let keyPath: string;

    const keyRecord = (key: IApiKeyPair) => MongoAdapter.getInstance().getNativeDb()
        .collection("system__userApiKeys").findOne({ _hid: toHid(contentTypeOf("system", "userApiKeys"), key.keyId) });
    const signsIn = async (key: IApiKeyPair): Promise<number> => (await signedInject(app, key, "GET", "/api/system/secrets")).statusCode;
    const secretRow = (key: IApiKeyPair) => MongoAdapter.getInstance().getNativeDb()
        .collection(SECRET_COLLECTION).findOne({ owner: apiKeyHid(key), path: "secret" });
    /** A key an administrator creates over REST: its secret is revealed once in the response. */
    const createOverRest = async (label: string): Promise<IApiKeyPair> => {
        const created = await signedInject(app, admin.key, "POST", "/api/content/system/userApiKeys", { label });
        expect(created.statusCode).toBe(200);
        const values = created.json<IValues>();
        return { keyId: hidHex(String(values._hid)), secret: String(values.secret) };
    };

    useSameRealmStructuredClone();

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        setSearchEngine(new InMemorySearchAdapter());
        ContentResolver.getInstance();
        await SecretService.getInstance().init();
        app = await buildRestApp();
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), "herp-apikey-secrets-"));
        keyPath = Path.join(root, "keyring.json");
        nconf.set("secrets", undefined);
        admin = (await installViaRest(app)).admin;
    });

    afterAll(async () => {
        nconf.set("secrets", undefined);
        Fs.rmSync(root, { recursive: true, force: true });
        await MongoAdapter.getInstance().getNativeDb().collection(SECRET_COLLECTION).deleteMany({});
        await MongoAdapter.getInstance().getNativeDb().collection(SECRET_KEYRING_COLLECTION).deleteMany({});
        await app?.close();
        await test.afterAll();
    });

    it("keeps the secret in the record while no keyring is configured, and signs as before", async () => {
        expect((await keyRecord(admin.key))?.secret).toBe(admin.key.secret);
        expect(await signsIn(admin.key)).toBe(200);
        expect(await reconcileApiKeySecrets()).toBe(0);
    });

    it("moves the secrets into the store once a keyring is configured; the keys keep signing", async () => {
        nconf.set("secrets", { keyPath });
        expect(await reconcileApiKeySecrets()).toBeGreaterThanOrEqual(1);

        expect((await keyRecord(admin.key))?.secret).toBeUndefined();
        expect(await signsIn(admin.key)).toBe(200);
        expect(await signsIn({ ...admin.key, secret: "not-the-secret" })).toBe(401);
        expect(await reconcileApiKeySecrets()).toBe(0);
    });

    it("stores a new key's secret in the store at once and reveals it only in the create response", async () => {
        nconf.set("secrets", { keyPath });
        const created = await signedInject(app, admin.key, "POST", "/api/content/system/userApiKeys", { label: "Fresh" });
        expect(created.statusCode).toBe(200);
        const values = created.json<IValues>();
        const key: IApiKeyPair = { keyId: hidHex(String(values._hid)), secret: String(values.secret) };

        expect(key.secret.length).toBeGreaterThan(20);
        expect((await keyRecord(key))?.secret).toBeUndefined();
        expect(await signsIn(key)).toBe(200);
    });

    it("refuses a key whose secret is only in a lost keyring", async () => {
        nconf.set("secrets", { keyPath });
        const kept = await createApiKey(admin.hid, "Kept in the store");
        expect(await reconcileApiKeySecrets()).toBe(1);

        Fs.renameSync(keyPath, `${keyPath}.away`);
        try {
            expect(await signsIn(kept)).toBe(401);
        } finally {
            Fs.renameSync(`${keyPath}.away`, keyPath);
        }
        expect(await signsIn(kept)).toBe(200);
    });

    it("keeps the secret of a key when an administrator edits the key, also after the next boot", async () => {
        nconf.set("secrets", { keyPath });
        const key = await createOverRest("Edited later");
        expect((await secretRow(key))?.v).toBe(1);

        const edited = await signedInject(app, admin.key, "PUT", `/api/content/system/userApiKeys/${apiKeyHid(key)}`, { label: "Edited", cloudAccess: true });
        expect(edited.statusCode).toBe(200);
        const record = await keyRecord(key);
        expect(record?.cloudAccess).toBe(true);
        // Before, the edit made a new secret and stored it in the record.
        expect(record?.secret).toBeUndefined();

        // The boot moves what is left in the records into the store.
        await reconcileApiKeySecrets();
        expect((await secretRow(key))?.v).toBe(1);
        expect(await signsIn(key)).toBe(200);
    });

    it("never overwrites a stored secret with one left in the record, and logs a warning", async () => {
        nconf.set("secrets", { keyPath });
        const key = await createOverRest("Stale record");
        const stale = "a-stale-secret-left-in-the-record";
        await MongoAdapter.getInstance().getNativeDb().collection("system__userApiKeys")
            .updateOne({ _hid: apiKeyHid(key) }, { $set: { secret: stale } });

        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        try {
            expect(await reconcileApiKeySecrets()).toBe(0);
            const warnings = log.mock.calls.map(([entry]) => entry)
                .filter((entry) => entry.variant === "warning" && entry.message.includes(apiKeyHid(key)));
            expect(warnings).toHaveLength(1);
            expect(warnings[0]).toMatchObject({ category: "secret", readableOnUi: false });
            expect(warnings[0].message).not.toContain(stale);
        } finally {
            log.mockRestore();
        }

        expect((await keyRecord(key))?.secret).toBeUndefined();
        expect((await secretRow(key))?.v).toBe(1);
        expect(await signsIn(key)).toBe(200);
        expect(await signsIn({ ...key, secret: stale })).toBe(401);
    });

    it("keeps an unreadable stored secret and the record's secret, so the key keeps signing", async () => {
        nconf.set("secrets", { keyPath });
        const key = await createOverRest("Unreadable row");
        // The row's key is not in the keyring any more, like after a lost keyring. An admin put the
        // real secret back into the record, and the check now reads it from there.
        await MongoAdapter.getInstance().getNativeDb().collection(SECRET_COLLECTION)
            .updateOne({ owner: apiKeyHid(key), path: "secret" }, { $set: { kid: "a-lost-key" } });
        await MongoAdapter.getInstance().getNativeDb().collection("system__userApiKeys")
            .updateOne({ _hid: apiKeyHid(key) }, { $set: { secret: key.secret } });
        expect(await signsIn(key)).toBe(200);

        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        try {
            expect(await reconcileApiKeySecrets()).toBe(0);
            const warnings = log.mock.calls.map(([entry]) => entry)
                .filter((entry) => entry.variant === "warning" && entry.message.includes(apiKeyHid(key)));
            expect(warnings).toHaveLength(1);
            expect(warnings[0]).toMatchObject({ category: "secret", readableOnUi: false });
            expect(warnings[0].message).not.toContain(key.secret);
        } finally {
            log.mockRestore();
        }

        // Before, the boot removed the record's secret, and the key answered 401.
        expect((await keyRecord(key))?.secret).toBe(key.secret);
        expect(await secretRow(key)).toMatchObject({ v: 1, kid: "a-lost-key" });
        expect(await signsIn(key)).toBe(200);
    });
});
