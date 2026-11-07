import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFieldKeyValue } from "../fields/fields/FieldKeyValue.js";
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
import HerpId from "../utils/idProvider/IdProvider.js";

/**
 * @file End-to-end spec of the rule "absent keeps, null empties" over the real REST stack, for the
 * field types that broke it. A null on a required keyValue answers 400 "This field is required",
 * like a null on a required string, and the record stays editable. A create of a required keyValue
 * with only null entries answers 400. An optional keyValue still empties with a null. An optional
 * enumeration keeps its value on an update and a delete that leave it out, and a null empties it.
 * A list keeps its 0 and false items and drops an empty string, as the web adds a new row as "".
 */

const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

describe("absent keeps, null empties", () => {

    const test = new TestSetup();
    let app: FastifyInstance;
    let key: IApiKeyPair;

    const rulesBundle = ConfigurationGenerator.bundles.bundle({ name: "rules" });
    const recordsEntity = ConfigurationGenerator.entities.entity({ name: "records", bundle: rulesBundle._hid.toString(), numberOfFields: 0 });

    const keyValueField = (name: string, optional: boolean): IFieldKeyValue => ({
        _hid: new HerpId("Field__keyValue").toString(),
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        type: "field",
        fieldType: "keyValue",
        name,
        label: name,
        optional,
        items: { ...ConfigurationGenerator.fields.fieldString(), name: "value", optional: true },
    });

    const signed = (method: Method, url: string, payload?: Record<string, unknown>) => signedInject(app, key, method, url, payload);
    const schema = () => ContentService.getInstance().getContentSchemaByName("rules", "records");
    /** The record as Mongo holds it, also after a delete. */
    const stored = async (hid: string): Promise<IValues | null> =>
        MongoAdapter.getInstance().getNativeDb().collection(ContentService.getInstance().getCollectionName(schema()))
            .findOne({ _id: new Mongoose.Types.ObjectId(hidHex(hid)) }) as Promise<IValues | null>;

    async function create(payload: Record<string, unknown>): Promise<string> {
        const response = await signed("POST", "/api/content/rules/records", { name: "n", kvReq: { a: "1" }, ...payload });
        expect({ status: response.statusCode, body: response.statusCode === 200 ? "" : response.body.slice(0, 300) }).toEqual({ status: 200, body: "" });
        return String(response.json<IValues>()._hid);
    }

    async function read(hid: string): Promise<IValues> {
        const response = await signed("GET", `/api/content/rules/records/${hid}`);
        expect(response.statusCode).toBe(200);
        return response.json<IValues>();
    }

    async function update(hid: string, payload: Record<string, unknown>): Promise<{ status: number; body: string }> {
        const response = await signed("PUT", `/api/content/rules/records/${hid}`, payload);
        return { status: response.statusCode, body: response.body };
    }

    useSameRealmStructuredClone();

    beforeAll(async () => {
        test.addConfiguration(rulesBundle);
        test.addConfiguration({
            ...recordsEntity,
            fields: {
                ...recordsEntity.fields,
                name: { ...ConfigurationGenerator.fields.fieldString(), name: "name" },
                note: { ...ConfigurationGenerator.fields.fieldString(), name: "note", optional: true },
                kvReq: keyValueField("kvReq", false),
                kvOpt: keyValueField("kvOpt", true),
                // Its own hid: the generator gives an enumeration a string field's hid.
                status: { ...ConfigurationGenerator.fields.fieldEnumeration(), _hid: new HerpId("Field__enumeration").toString(), name: "status", optional: true },
                counts: { ...ConfigurationGenerator.fields.fieldMultiple({ ...ConfigurationGenerator.fields.fieldNumber(), name: "count" }), name: "counts", optional: true },
                flags: { ...ConfigurationGenerator.fields.fieldMultiple({ ...ConfigurationGenerator.fields.fieldBoolean(), name: "flag" }), name: "flags", optional: true },
                words: { ...ConfigurationGenerator.fields.fieldMultiple({ ...ConfigurationGenerator.fields.fieldString(), name: "word", optional: true }), name: "words", optional: true },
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

    it("refuses a null on a required keyValue with \"This field is required\", like a null on a required string", async () => {
        const hid = await create({});

        const mapRefused = await update(hid, { kvReq: null });
        const stringRefused = await update(hid, { name: null });

        expect(mapRefused.status).toBe(400);
        expect(mapRefused.body).toContain("This field is required");
        expect(mapRefused.body).toContain("kvReq");
        expect(stringRefused.status).toBe(400);
        expect(stringRefused.body).toContain("This field is required");

        // The record keeps its entries and can still be saved.
        expect((await read(hid)).kvReq).toEqual({ a: "1" });
        expect((await update(hid, { note: "still editable" })).status).toBe(200);
    });

    it("refuses a create of a required keyValue with only null entries", async () => {
        const refused = await signed("POST", "/api/content/rules/records", { name: "n", kvReq: { k: null } });

        expect(refused.statusCode).toBe(400);
    });

    it("empties an optional keyValue with a null", async () => {
        const hid = await create({ kvOpt: { b: "2" } });

        expect((await update(hid, { kvOpt: null })).status).toBe(200);

        expect((await read(hid)).kvOpt ?? {}).toEqual({});
    });

    it("keeps an optional enumeration on an update and a delete that leave it out, and a null empties it", async () => {
        const hid = await create({ status: "two" });

        expect((await update(hid, { note: "changed" })).status).toBe(200);
        expect((await read(hid)).status).toBe("two");

        expect((await update(hid, { status: null })).status).toBe(200);
        expect(await read(hid)).not.toHaveProperty("status");

        const deletedHid = await create({ status: "three" });
        expect((await signed("DELETE", `/api/content/rules/records/${deletedHid}`)).statusCode).toBe(200);
        expect(await stored(deletedHid)).toMatchObject({ deleted: true, status: "three" });
    });

    it("keeps 0 and false in a list and drops an empty string, on create and on update", async () => {
        const hid = await create({ counts: [0, 1], flags: [false, true], words: ["", "a"] });

        expect(await read(hid)).toMatchObject({ counts: [0, 1], flags: [false, true], words: ["a"] });

        expect((await update(hid, { counts: [2, 0], flags: [true, false], words: ["b", ""] })).status).toBe(200);
        expect(await read(hid)).toMatchObject({ counts: [2, 0], flags: [true, false], words: ["b"] });
    });
});
