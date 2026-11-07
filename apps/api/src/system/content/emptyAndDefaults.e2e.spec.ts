import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IApiKeyPair, Method } from "../../../test/restHarness.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import { buildRestApp, installViaRest, signedInject, useSameRealmStructuredClone } from "../../../test/restHarness.js";
import SocketService from "../../api/websocket/SocketService.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import Mongoose from "mongoose";
import { hidHex } from "herp-types";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import { setSearchEngine } from "../search/SearchEngineFactory.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import ContentService from "./ContentService.js";

/**
 * @file End-to-end spec of emptying fields and of defaults over the real REST stack: a `null`
 * empties a field for good (no default comes back on the update or on a read), a default is
 * filled only by a create, and a read shows only what is stored.
 */

const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

describe("emptying fields and filling defaults", () => {

    const test = new TestSetup();
    let app: FastifyInstance;
    let key: IApiKeyPair;

    const shopBundle = ConfigurationGenerator.bundles.bundle({ name: "shop" });
    const notesEntity = ConfigurationGenerator.entities.entity({ name: "notes", bundle: shopBundle._hid.toString(), numberOfFields: 0 });

    const signed = (method: Method, url: string, payload?: Record<string, unknown>) => signedInject(app, key, method, url, payload);
    const schema = () => ContentService.getInstance().getContentSchemaByName("shop", "notes");
    const collection = () => MongoAdapter.getInstance().getNativeDb().collection(ContentService.getInstance().getCollectionName(schema()));

    async function create(payload: Record<string, unknown>): Promise<IValues> {
        const response = await signed("POST", "/api/content/shop/notes", payload);
        expect(response.statusCode).toBe(200);
        return response.json<IValues>();
    }

    async function read(hid: string): Promise<IValues> {
        const response = await signed("GET", `/api/content/shop/notes/${hid}`);
        expect(response.statusCode).toBe(200);
        return response.json<IValues>();
    }

    useSameRealmStructuredClone();

    beforeAll(async () => {
        test.addConfiguration(shopBundle);
        test.addConfiguration({
            ...notesEntity,
            fields: {
                ...notesEntity.fields,
                name: { ...ConfigurationGenerator.fields.fieldString(), name: "name" },
                title: { ...ConfigurationGenerator.fields.fieldString(), name: "title", optional: true, defaultValue: "Untitled" },
                note: { ...ConfigurationGenerator.fields.fieldString(), name: "note", optional: true },
                flag: { ...ConfigurationGenerator.fields.fieldBoolean(), name: "flag", optional: true, defaultValue: true },
                address: {
                    ...ConfigurationGenerator.fields.fieldDocument({
                        street: { ...ConfigurationGenerator.fields.fieldString(), name: "street", optional: true },
                        city: { ...ConfigurationGenerator.fields.fieldString(), name: "city", optional: true, defaultValue: "Krumbach" },
                    }),
                    name: "address",
                    optional: true,
                },
            },
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
        setSearchEngine(new InMemorySearchAdapter());
        ContentResolver.getInstance();
        app = await buildRestApp();
        key = (await installViaRest(app)).admin.key;
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("a create fills the defaults of the fields it does not send", async () => {
        const created = await create({ name: "n", address: { street: "Main" } });

        expect(created).toMatchObject({ title: "Untitled", flag: true, address: { street: "Main", city: "Krumbach" } });
    });

    it("a create leaves a field sent as null empty, even one with a default", async () => {
        const created = await create({ name: "n", title: null, flag: null });
        const hid = String(created._hid);

        expect(created).not.toHaveProperty("title");
        expect(created).not.toHaveProperty("flag");
        expect(await read(hid)).not.toHaveProperty("title");
    });

    it("an update with null empties the field for good, a default does not come back", async () => {
        const created = await create({ name: "n", title: "Set", note: "text", flag: false, address: { street: "Main", city: "Ulm" } });
        const hid = String(created._hid);

        const updated = await signed("PUT", `/api/content/shop/notes/${hid}`, { title: null, note: null, flag: null, address: { city: null } });
        expect(updated.statusCode).toBe(200);

        const stored = await read(hid);
        expect(stored).toMatchObject({ name: "n", address: { street: "Main" } });
        expect(stored).not.toHaveProperty("title");
        expect(stored).not.toHaveProperty("note");
        expect(stored).not.toHaveProperty("flag");
        expect(stored.address).not.toHaveProperty("city");

        // Another update leaves the emptied fields empty too.
        await signed("PUT", `/api/content/shop/notes/${hid}`, { note: "again" });
        expect(await read(hid)).not.toHaveProperty("title");
    });

    it("an update refuses to empty a required field", async () => {
        const created = await create({ name: "n" });

        const refused = await signed("PUT", `/api/content/shop/notes/${String(created._hid)}`, { name: null });
        expect(refused.statusCode).toBe(400);
        expect(await read(String(created._hid))).toMatchObject({ name: "n" });
    });

    it("a read shows what is stored: an older record without a defaulted field shows it empty", async () => {
        // A record stored before the defaulted fields existed: created, then stripped of them.
        const hid = String((await create({ name: "legacy", address: { street: "Old" } }))._hid);
        await collection().updateOne({ _id: new Mongoose.Types.ObjectId(hidHex(hid)) }, { $unset: { title: "", flag: "", "address.city": "" } });

        const stored = await read(hid);
        expect(stored).toMatchObject({ name: "legacy", address: { street: "Old" } });
        expect(stored).not.toHaveProperty("title");
        expect(stored).not.toHaveProperty("flag");
        expect(stored.address).not.toHaveProperty("city");
    });
});
