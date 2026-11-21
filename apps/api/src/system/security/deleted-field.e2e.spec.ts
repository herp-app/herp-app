import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import type { IAccount, RolePermission } from "../../../test/restHarness.js";
import TestSetup from "../../../test/TestSetup.js";
import { buildRestApp, createAccount, hidOf, installViaRest, signedInject, useSameRealmStructuredClone } from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";

/**
 * @file The system field `deleted` on the content API, with an in-memory Mongo. A create or an
 * update that changes it needs the right to delete the record, like a DELETE. This holds for both
 * ways: deleting by `deleted: true` and bringing a record back by `deleted: false`. The integrator
 * does both. A write that sends back the stored value needs no right, because every form sends
 * the loaded record back. A value like "true" counts as a change. Filtering by `deleted` stays
 * open. Before, a user without the delete right could hide a record by PUT `{ deleted: true }`.
 */

const BUNDLE = "Bundle.6aed58aa5de906843ec94efb";
const HOLDER_ENTITY = "Entity.6aed58aa2f4d4ec9dee52250";
const TITLE = "Field__string.6aed58ab4fddafafd9202de7";
/** The system fields every content entity carries (audit and soft delete). */
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};

const CONFIGURATIONS: Array<Record<string, unknown>> = [
    { _hid: BUNDLE, type: "bundle", name: "delfield", label: "Deleted field" },
    { _hid: TITLE, type: "field", bundle: BUNDLE, name: "title", label: "Title", fieldType: "string", optional: true },
    { _hid: HOLDER_ENTITY, type: "entity", bundle: BUNDLE, name: "holder", label: "Holder", fields: { ...SYSTEM_FIELDS, title: TITLE } },
];

describe("the deleted field changes only with the right to delete", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    let editor: IAccount;
    let deleter: IAccount;

    for (const configuration of CONFIGURATIONS) {
        test.addConfiguration(configuration as never);
    }

    useSameRealmStructuredClone();

    const stored = (hid: string) => MongoAdapter.getInstance().getNativeDb().collection("delfield__holder").findOne({ _hid: hid });
    const create = (account: IAccount, content: IValues) => signedInject(app, account.key, "POST", "/api/content/delfield/holder", content);
    const put = (account: IAccount, hid: string, content: IValues) => signedInject(app, account.key, "PUT", `/api/content/delfield/holder/${hid}`, content);
    const newRecord = async (): Promise<string> => {
        const created = await create(admin, { title: "t" });
        expect(created.statusCode).toBe(200);
        return hidOf(created.json<IValues>()._hid);
    };
    const accountWith = async (name: string, actions: Array<string>): Promise<IAccount> => {
        const permissions: Array<RolePermission> = [{ label: "Holders", type: "allow", schema: "Content__delfield__holder", actions } as RolePermission];
        const role = await signedInject(app, admin.key, "POST", "/api/content/system/roles", { title: name, type: "custom", permissions });
        expect(role.statusCode).toBe(200);
        return createAccount(name, [hidOf(role.json<IValues>()._hid)], admin.hid);
    };

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        app = await buildRestApp();
        ({ admin } = await installViaRest(app));
        editor = await accountWith("holderEditor", ["read", "update", "create"]);
        deleter = await accountWith("holderDeleter", ["read", "update", "create", "delete"]);
    }, 600000);

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("refuses a change of deleted by a writer without the delete right, and keeps the record", async () => {
        const hid = await newRecord();
        for (const value of [true, "true", 1]) {
            const answer = await put(editor, hid, { deleted: value });
            expect({ value, status: answer.statusCode }).toEqual({ value, status: 403 });
        }
        expect((await stored(hid))?.deleted).toBeUndefined();

        const refused = await create(editor, { title: "hidden", deleted: true });
        expect(refused.statusCode).toBe(403);
    });

    it("takes the stored value sent back without the delete right", async () => {
        const hid = await newRecord();
        const read = await signedInject(app, editor.key, "GET", `/api/content/delfield/holder/${hid}`);
        expect(read.statusCode).toBe(200);
        const echo = await put(editor, hid, { ...read.json<IValues>(), title: "renamed" });
        expect(echo.statusCode).toBe(200);
        expect((await put(editor, hid, { deleted: false })).statusCode).toBe(200);
        expect((await put(editor, hid, { deleted: null })).statusCode).toBe(200);
        expect((await create(editor, { title: "kept", deleted: false })).statusCode).toBe(200);
        expect((await stored(hid))?.title).toBe("renamed");
    });

    it("lets a writer with the delete right delete and bring back a record by a write, as the integrator does", async () => {
        const hid = await newRecord();
        expect((await put(deleter, hid, { deleted: true })).statusCode).toBe(200);
        expect((await stored(hid))?.deleted).toBe(true);

        // Without the delete right the record cannot be brought back either.
        expect((await put(editor, hid, { deleted: false })).statusCode).toBe(403);
        expect((await stored(hid))?.deleted).toBe(true);

        expect((await put(deleter, hid, { deleted: false })).statusCode).toBe(200);
        expect((await stored(hid))?.deleted).toBe(false);

        const created = await create(deleter, { title: "born deleted", deleted: true });
        expect(created.statusCode).toBe(200);
        expect((await stored(hidOf(created.json<IValues>()._hid)))?.deleted).toBe(true);
    });

    it("keeps filtering by deleted open for a reader without the delete right", async () => {
        const hid = await newRecord();
        expect((await put(admin, hid, { deleted: true })).statusCode).toBe(200);
        const filter = encodeURIComponent(JSON.stringify({ fields: { deleted: { $eq: true } } }));
        const listed = await signedInject(app, editor.key, "GET", `/api/content/delfield/holder?filter=${filter}`);
        expect(listed.statusCode).toBe(200);
        expect(listed.json<IListResponse<IValues>>().data.map((row) => String(row._hid))).toContain(hid);
    });
});
