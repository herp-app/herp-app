import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";
import nconf from "nconf";
import { jest } from "@jest/globals";
import type { Hid } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFilter } from "../filters/Filter.js";
import type App from "../apps/model/App.js";
import type User from "../user/User.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import SocketService from "../../api/websocket/SocketService.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import AppResolver from "../../resolvers/AppResolver.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import SecretResolver from "../../resolvers/SecretResolver.js";
import SecretService from "../secrets/SecretService.js";
import { SECRET_COLLECTION } from "../secrets/LocalSecretStore.js";
import ValidationError from "../schemas/ValidationError.js";
import HerpId from "../utils/idProvider/IdProvider.js";

// Content writes emit on the events socket namespace; it is irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/**
 * @file End-to-end tests for the `secret` field on content: the value never reaches the record,
 * a read shows only its status (to administrators too), an update keeps, replaces or clears it,
 * a set is refused before the write while no keyring can be used, a serial format cannot copy it,
 * a filter on it is refused also inside a document, and only the app owning the entity's bundle
 * gets the value back. A secret as the items of a keyValue or a list is refused with 400 and stores
 * nothing, with and without another secret field on the entity. This also holds for keyValue items
 * given as the hid of a registered field (as yml gives them) inside a document or a list, and for a
 * registered document behind such a hid that holds a secret.
 */
describe("Secret fields on content", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "vault" });
    const otherBundle = ConfigurationGenerator.bundles.bundle({ name: "elsewhere" });
    const secretField = (name: string) => ({ ...ConfigurationGenerator.fields.fieldString(), _hid: new HerpId("Field__secret").toString(), fieldType: "secret", name, label: name, optional: true });
    const serialField = (format: string) => ({ ...ConfigurationGenerator.fields.fieldString(), _hid: new HerpId("Field__serial").toString(), fieldType: "serial", name: "code", label: "Code", format });
    const TENANT = new HerpId("Content__system__tenants").toString();
    const keyValueField = (name: string, items: Record<string, unknown> | string) => ({ ...ConfigurationGenerator.fields.fieldString(), _hid: new HerpId("Field__keyValue").toString(), fieldType: "keyValue", name, label: name, optional: true, items });
    const multipleField = (name: string, items: Record<string, unknown>) => ({ ...ConfigurationGenerator.fields.fieldString(), _hid: new HerpId("Field__multiple").toString(), fieldType: "multiple", name, label: name, optional: true, items });
    // Secrets as items: of a keyValue, of a list and of a keyValue of lists.
    const itemSecretFields = () => ({
        label: { ...ConfigurationGenerator.fields.fieldString(), name: "label", label: "Label" },
        codes: keyValueField("codes", secretField("items")),
        pins: multipleField("pins", secretField("items")),
        codeLists: keyValueField("codeLists", multipleField("items", secretField("items"))),
    });
    // Registered fields, given by hid as the yml configs give the items of a keyValue.
    const registeredSecret = { ...secretField("code"), bundle: bundle._hid.toString() };
    const registeredPinDocument = {
        ...ConfigurationGenerator.fields.fieldDocument({ pin: secretField("pin") }),
        bundle: bundle._hid.toString(), name: "pinDocument", label: "Pin", optional: true,
    };
    // Each entity has one of these shapes and no other secret field.
    const refItemEntities: Array<{ name: string; fields: Record<string, unknown>; payload: Record<string, unknown> }> = [
        {
            name: "secretRefInDocument",
            fields: { doc: { ...ConfigurationGenerator.fields.fieldDocument({ kv: keyValueField("kv", registeredSecret._hid) }), name: "doc", optional: true } },
            payload: { doc: { kv: { a: { $secret: "set", value: "REF-DOC" } } } },
        },
        {
            name: "secretRefInList",
            fields: { rows: multipleField("rows", keyValueField("items", registeredSecret._hid)) },
            payload: { rows: [{ a: { $secret: "set", value: "REF-LIST" } }] },
        },
        {
            name: "documentRefInDocument",
            fields: { doc: { ...ConfigurationGenerator.fields.fieldDocument({ kv: keyValueField("kv", registeredPinDocument._hid) }), name: "doc", optional: true } },
            payload: { doc: { kv: { a: { pin: { $secret: "set", value: "REF-PIN" } } } } },
        },
    ];

    let root: string;
    let admin: User;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(otherBundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "accounts",
            fields: {
                label: { ...ConfigurationGenerator.fields.fieldString(), name: "label", label: "Label" },
                password: secretField("password"),
                credentials: { ...ConfigurationGenerator.fields.fieldDocument({ token: secretField("token") }), name: "credentials", optional: true },
            },
        });
        // Serials whose format names a secret: one at the top level, one inside a document.
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "serials",
            fields: {
                token: secretField("token"),
                code: serialField("S-{{context(record:/token.value)}}"),
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "nestedSerials",
            fields: {
                credentials: { ...ConfigurationGenerator.fields.fieldDocument({ token: secretField("token") }), name: "credentials", optional: true },
                code: serialField("S-{{context(record:/credentials.token.value)}}"),
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "itemSecrets",
            fields: itemSecretFields(),
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "itemSecretsWithPassword",
            fields: { ...itemSecretFields(), password: secretField("password") },
        });
        test.addConfiguration(registeredSecret);
        test.addConfiguration(registeredPinDocument);
        for (const entity of refItemEntities) {
            test.addConfiguration({
                ...ConfigurationGenerator.entities.entity(),
                bundle: bundle._hid.toString(),
                name: entity.name,
                fields: { label: { ...ConfigurationGenerator.fields.fieldString(), name: "label", label: "Label" }, ...entity.fields },
            });
        }
        await test.enableMongoAdapter();
        await test.beforeAll();
        await SecretService.getInstance().init();
        admin = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Content", ["all"])]));
    });

    beforeEach(async () => {
        await test.beforeEach();
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), "herp-secret-field-"));
        nconf.set("secrets", { keyPath: Path.join(root, "keyring.json") });
    });

    afterEach(async () => {
        nconf.set("secrets", undefined);
        Fs.rmSync(root, { recursive: true, force: true });
        await MongoAdapter.getInstance().getNativeDb().collection(SECRET_COLLECTION).deleteMany({});
        await test.afterEach();
    });

    afterAll(async () => { await test.afterAll(); });

    const create = (content: Record<string, unknown>) => ContentResolver.getInstance().createContent({
        user: admin, bundle: "vault", entity: "accounts", content: content as IValues, tenant: TENANT,
    });
    const read = (hid: string) => ContentResolver.getInstance().getContentById({ user: admin, bundle: "vault", entity: "accounts", id: hid, tenant: TENANT });
    const update = (hid: string, content: Record<string, unknown>) => ContentResolver.getInstance().updateContent({
        user: admin, bundle: "vault", entity: "accounts", id: hid, content: content as IValues, tenant: TENANT,
    });
    const stored = (hid: string) => MongoAdapter.getInstance().getNativeDb().collection("vault__accounts").findOne({ _hid: hid });
    // The app's identity check is AppResolver's (covered with the app settings); here it answers the given app.
    const revealAs = async (app: Partial<App>, owner: string, path: Array<string>) => {
        const spy = jest.spyOn(AppResolver.getInstance(), "appOfCaller").mockResolvedValue({ app: app as App });
        try {
            return await SecretResolver.getInstance().reveal({ user: admin, credential: { kind: "apiKey" }, owner, path });
        } finally {
            spy.mockRestore();
        }
    };

    it("stores nothing in the record and shows only the status, to an administrator too", async () => {
        const created = await create({ label: "Mailbox", password: { $secret: "set", value: "hunter2" }, credentials: { token: { $secret: "set", value: "tok-123" } } });
        const hid = String(created._hid);

        expect(created.password).toEqual({ $secretStatus: "set" });
        expect(JSON.stringify(await stored(hid))).not.toContain("hunter2");
        expect(JSON.stringify(await stored(hid))).not.toContain("tok-123");

        const got = await read(hid);
        expect(got.password).toEqual({ $secretStatus: "set" });
        expect((got.credentials as IValues).token).toEqual({ $secretStatus: "set" });

        const listed = await ContentResolver.getInstance().findContent({ user: admin, bundle: "vault", entity: "accounts", tenant: TENANT });
        expect(listed.data[0].password).toEqual({ $secretStatus: "set" });
        expect(JSON.stringify(listed)).not.toContain("hunter2");

        expect(await SecretService.getInstance().reveal({ owner: hid, path: ["password"] })).toBe("hunter2");
        expect(await SecretService.getInstance().reveal({ owner: hid, path: ["credentials", "token"] })).toBe("tok-123");
    });

    it("keeps the value when the read status comes back, replaces it on set and removes it on clear", async () => {
        const hid = String((await create({ label: "Mailbox", password: { $secret: "set", value: "first" } }))._hid);

        const echoed = await read(hid);
        await update(hid, { ...echoed, label: "Renamed" });
        expect(await SecretService.getInstance().reveal({ owner: hid, path: ["password"] })).toBe("first");

        await update(hid, { password: { $secret: "set", value: "second" } });
        expect(await SecretService.getInstance().reveal({ owner: hid, path: ["password"] })).toBe("second");

        const cleared = await update(hid, { password: { $secret: "clear" } });
        expect(cleared.password).toBeUndefined();
        expect((await read(hid)).password).toBeUndefined();
    });

    it("never copies the plain value of a secret into a serial, also inside a document", async () => {
        const createIn = (entity: string, content: Record<string, unknown>) => ContentResolver.getInstance().createContent({
            user: admin, bundle: "vault", entity, content: content as IValues, tenant: TENANT,
        }).then((values) => ({ values }), (error: unknown) => ({ error }));
        const cases: Array<[string, Record<string, unknown>]> = [
            ["serials", { token: { $secret: "set", value: "PLAIN-TOP" } }],
            ["nestedSerials", { credentials: { token: { $secret: "set", value: "PLAIN-NESTED" } } }],
        ];
        for (const [entity, content] of cases) {
            const result = await createIn(entity, content);
            const records = await MongoAdapter.getInstance().getNativeDb().collection(`vault__${entity}`).find({}).toArray();
            expect(JSON.stringify(result)).not.toMatch(/PLAIN-/);
            expect(JSON.stringify(records)).not.toMatch(/PLAIN-/);
            // The format cannot be resolved, so the create fails closed and writes nothing.
            expect("error" in result && result.error).toBeInstanceOf(ValidationError);
            expect("error" in result && (result.error as ValidationError).message).not.toMatch(/PLAIN-/);
            expect(records).toHaveLength(0);
        }
    });

    it("refuses a filter on a secret, also inside a document", async () => {
        await create({ label: "Mailbox", password: { $secret: "set", value: "hunter2" }, credentials: { token: { $secret: "set", value: "tok-123" } } });
        const find = (fields: IFilter["fields"]) => ContentResolver.getInstance().findContent({
            user: admin, bundle: "vault", entity: "accounts", tenant: TENANT, filter: { _hid: "", fields },
        });
        const refused: Array<IFilter["fields"]> = [{ password: { $exists: true } }, { "credentials.token": { $exists: true } }];
        for (const fields of refused) {
            await expect(find(fields)).rejects.toBeInstanceOf(ValidationError);
        }
        expect((await find({ label: { $eq: "Mailbox" } })).length).toBe(1);
    });

    /** A create and an update with each payload answer 400, and no record, no change and no secret is stored. */
    const expectSecretItemsRefused = async (entity: string, payloads: ReadonlyArray<Record<string, unknown>>, marker: RegExp) => {
        const collection = MongoAdapter.getInstance().getNativeDb().collection(`vault__${entity}`);
        const createIn = (content: Record<string, unknown>) => ContentResolver.getInstance().createContent({
            user: admin, bundle: "vault", entity, content: content as IValues, tenant: TENANT,
        });
        const updateIn = (id: string, content: Record<string, unknown>) => ContentResolver.getInstance().updateContent({
            user: admin, bundle: "vault", entity, id, content: content as IValues, tenant: TENANT,
        });
        const kept = String((await createIn({ label: "Kept" }))._hid);
        const before = await collection.findOne({ _hid: kept });

        for (const payload of payloads) {
            const created = await createIn({ label: "Refused", ...payload }).catch((error: unknown) => error);
            expect(created).toBeInstanceOf(ValidationError);
            expect((created as ValidationError).errorText).toBe("This field cannot take a secret here");
            expect(await collection.countDocuments({ label: "Refused" })).toBe(0);

            const updated = await updateIn(kept, { label: "Changed", ...payload }).catch((error: unknown) => error);
            expect(updated).toBeInstanceOf(ValidationError);
            expect((updated as ValidationError).errorText).toBe("This field cannot take a secret here");
            expect(await collection.findOne({ _hid: kept })).toEqual(before);
        }
        expect(await MongoAdapter.getInstance().getNativeDb().collection(SECRET_COLLECTION).countDocuments({})).toBe(0);
        expect(JSON.stringify(await collection.find({}).toArray())).not.toMatch(marker);
    };

    it("refuses a secret as the items of a keyValue or a list and stores nothing, with and without another secret field", async () => {
        const payloads: Array<Record<string, unknown>> = [
            { codes: { a: { $secret: "set", value: "ITEM-KV" } } },
            { pins: [{ $secret: "set", value: "ITEM-LIST" }] },
            { codeLists: { a: [{ $secret: "set", value: "ITEM-KV-LIST" }] } },
        ];
        for (const entity of ["itemSecrets", "itemSecretsWithPassword"]) {
            await expectSecretItemsRefused(entity, payloads, /ITEM-/);
        }
    });

    it("refuses a secret behind the items hid of a keyValue in a document or a list, with no other secret field", async () => {
        for (const entity of refItemEntities) {
            await expectSecretItemsRefused(entity.name, [entity.payload], /REF-/);
        }
    });

    it("refuses a plain value without echoing it", async () => {
        const error = await create({ label: "Mailbox", password: "hunter2" }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ValidationError);
        expect(JSON.stringify({ message: (error as ValidationError).message, value: (error as ValidationError).value })).not.toContain("hunter2");
    });

    it("refuses a set before the record is written while no keyring is configured", async () => {
        nconf.set("secrets", undefined);
        await expect(create({ label: "Lost", password: { $secret: "set", value: "hunter2" } })).rejects.toMatchObject({ reason: "unconfigured" });
        const records = await MongoAdapter.getInstance().getNativeDb().collection("vault__accounts").countDocuments({ label: "Lost" });
        expect(records).toBe(0);
    });

    it("hands the value only to the app that owns the entity's bundle", async () => {
        const hid = String((await create({ label: "Mailbox", password: { $secret: "set", value: "hunter2" } }))._hid);
        const appHid = new HerpId("App").toString();

        expect(await revealAs({ bundle: String(bundle._hid) as Hid<"Bundle">, _hid: { toString: () => appHid } as never }, hid, ["password"])).toEqual({ value: "hunter2" });
        expect(await revealAs({ bundle: String(otherBundle._hid) as Hid<"Bundle">, _hid: { toString: () => appHid } as never }, hid, ["password"])).toEqual({ refused: "notOwner" });
        await expect(revealAs({ bundle: String(bundle._hid) as Hid<"Bundle">, _hid: { toString: () => appHid } as never }, hid, ["label"])).rejects.toMatchObject({ category: "data" });
    });

    it("refuses a person's session, however privileged", async () => {
        const hid = String((await create({ label: "Mailbox", password: { $secret: "set", value: "hunter2" } }))._hid);
        const result = await SecretResolver.getInstance().reveal({ user: admin, credential: { kind: "accessToken", paired: false }, owner: hid, path: ["password"] });
        expect(result).toEqual({ refused: "credential" });
    });

    it("keeps the recovery kit from anyone but an administrator", async () => {
        await create({ label: "Mailbox", password: { $secret: "set", value: "hunter2" } });
        await expect(SecretResolver.getInstance().recoveryKit(admin)).rejects.toMatchObject({ category: "permission" });
        await expect(SecretResolver.getInstance().confirmRecovery(admin)).rejects.toMatchObject({ category: "permission" });
    });
});
