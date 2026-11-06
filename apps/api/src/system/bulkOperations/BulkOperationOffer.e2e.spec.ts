import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { ISchema } from "../schemas/ISchema.js";
import type { IAccount, RolePermission } from "../../../test/restHarness.js";
import TestSetup from "../../../test/TestSetup.js";
import { buildRestApp, createAccount, hidOf, installViaRest, signedInject, useSameRealmStructuredClone } from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import BulkOperationDocumentService from "./BulkOperationDocument.js";
import BulkOperationService from "./BulkOperationService.js";
import ContentSchema from "../content/ContentSchema.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";

/**
 * @file A bulk edit takes only what the bulk form offers its caller, on the content API with an
 * in-memory Mongo. The form offers nothing below a keyValue. A request for a path or an operation
 * the form does not show is refused with a 400 before any record is read, in the dry run and in the
 * run: a path named like a JavaScript built-in (`__proto__`, `toString`), a field type the form
 * leaves out (a keyValue), a path below a keyValue, a system field, an operation the field does not
 * take, and a field the caller's role may not update. Before, the server took any path, so a
 * `__proto__` path wrote every key of its value into the record, `deleted` included. The offer is
 * kept per content schema instance, so a changed entity gets a new offer at once.
 */

const BUNDLE = "Bundle.6aed55f6c6efde592d3c9f1f";
const HOLDER_ENTITY = "Entity.6aed55f8ebe901c053620a63";
const F = {
    title: "Field__string.6aed55f62839099a07bfb1d9",
    note: "Field__string.6aed55f695001303a409fe33",
    locked: "Field__string.6aed55f639e45953bcd7416a",
    caption: "Field__string.6aed55f7c8be0c460bfc7fa7",
    entryDoc: "Field__document.6aed55f710380c53a43234d4",
    kv: "Field__keyValue.6aed55f728714a7f21a848c5",
    kvDoc: "Field__keyValue.6aed55f7f38c8cbd74b6b9f0",
    tags: "Field__multiple.6aed55f8cea57ebcf2c8f6b7",
};
/** The system fields every content entity carries (audit and soft delete). */
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};
const field = (hid: string, name: string, fieldType: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
    ({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });

const CONFIGURATIONS: Array<Record<string, unknown>> = [
    { _hid: BUNDLE, type: "bundle", name: "bulkoffer", label: "Bulk offer" },
    field(F.title, "title", "string", { optional: false }),
    field(F.note, "note", "string"),
    field(F.locked, "locked", "string"),
    field(F.caption, "caption", "string"),
    field(F.entryDoc, "entryDoc", "document", { fields: { caption: F.caption } }),
    field(F.kv, "kv", "keyValue", { items: F.note }),
    field(F.kvDoc, "kvDoc", "keyValue", { items: F.entryDoc }),
    field(F.tags, "tags", "multiple", { items: F.note }),
    {
        _hid: HOLDER_ENTITY, type: "entity", bundle: BUNDLE, name: "holder", label: "Holder",
        fields: { ...SYSTEM_FIELDS, title: F.title, note: F.note, locked: F.locked, kv: F.kv, kvDoc: F.kvDoc, tags: F.tags },
    },
];

/** A bulk operation as a client sends it. */
type Operation = { field: string; operation: string; value?: unknown };

describe("a bulk edit takes only what the bulk form offers", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    let editor: IAccount;

    for (const configuration of CONFIGURATIONS) {
        test.addConfiguration(configuration as never);
    }

    useSameRealmStructuredClone();

    const stored = (hid: string) => MongoAdapter.getInstance().getNativeDb().collection("bulkoffer__holder").findOne({ _hid: hid });
    const newRecord = async (): Promise<string> => {
        const created = await signedInject(app, admin.key, "POST", "/api/content/bulkoffer/holder", { title: "t", note: "n", locked: "l", kv: { a: "x" }, tags: ["a"] });
        expect(created.statusCode).toBe(200);
        return hidOf(created.json<IValues>()._hid);
    };
    const bulk = (account: IAccount, hids: Array<string>, operations: Array<Operation>, dryRun: boolean) =>
        signedInject(app, account.key, "POST", "/api/content/bulkoffer/holder/bulk", { hids, dryRun, operations });
    const waitRun = async (runId: string) => {
        let state = BulkOperationDocumentService.getInstance().getRun(runId);
        for (let i = 0; i < 300 && state?.status === "running"; i++) {
            await new Promise((resolve) => setTimeout(resolve, 10));
            state = BulkOperationDocumentService.getInstance().getRun(runId);
        }
        return state;
    };

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        app = await buildRestApp();
        ({ admin } = await installViaRest(app));
        const permissions: Array<RolePermission> = [
            { label: "Holders", type: "allow", schema: "Content__bulkoffer__holder", actions: ["read", "update", "create", "bulkOperations"] },
            { label: "Locked", type: "disallow", schema: "Content__bulkoffer__holder", actions: ["update", "create"], fields: ["locked"] } as RolePermission,
        ];
        const role = await signedInject(app, admin.key, "POST", "/api/content/system/roles", { title: "bulkEditor", type: "custom", permissions });
        expect(role.statusCode).toBe(200);
        editor = await createAccount("bulkEditor", [hidOf(role.json<IValues>()._hid)], admin.hid);
    }, 600000);

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("offers no path below a keyValue, and no keyValue itself", async () => {
        const served = await signedInject(app, admin.key, "GET", "/api/content/bulkoffer/holder/bulk-schema");
        expect(served.statusCode).toBe(200);
        const blocks = served.json<ISchema>().operations.items["fields"] as ISchema;
        expect(Object.keys(blocks).sort()).toEqual(["locked", "note", "tags", "title"]);
    });

    it("refuses a path or an operation the form does not offer, in the dry run and in the run", async () => {
        const hid = await newRecord();
        const before = await stored(hid);
        const refused: Array<[Operation, string]> = [
            [{ field: "__proto__", operation: "set", value: { title: "HACK", deleted: true } }, "The field __proto__ cannot be edited in bulk"],
            [{ field: "toString", operation: "set", value: "HACK" }, "The field toString cannot be edited in bulk"],
            [{ field: "kv", operation: "set", value: { b: "HACK" } }, "The field kv cannot be edited in bulk"],
            [{ field: "kvDoc/caption", operation: "set", value: "HACK" }, "The field kvDoc/caption cannot be edited in bulk"],
            [{ field: "deleted", operation: "set", value: true }, "The field deleted cannot be edited in bulk"],
            [{ field: "title", operation: "addItems", value: ["HACK"] }, "The operation addItems is not offered for the field title"],
            [{ field: "title", operation: "clear" }, "The operation clear is not offered for the field title"],
            [{ field: "note", operation: "toString" }, "The operation toString is not offered for the field note"],
        ];
        for (const [operation, message] of refused) {
            for (const dryRun of [true, false]) {
                const answer = await bulk(admin, [hid], [operation], dryRun);
                expect({ field: operation.field, operation: operation.operation, dryRun, status: answer.statusCode }).toEqual({ field: operation.field, operation: operation.operation, dryRun, status: 400 });
                expect(answer.body).toContain(message);
            }
        }
        // Nothing was written: no operation reached the record.
        const after = await stored(hid);
        expect(after?.title).toBe("t");
        expect(after?.deleted).toBeUndefined();
        expect(after?.updatedAt).toEqual(before?.updatedAt);
    });

    it("refuses a field the caller's role may not update, and takes the fields it may", async () => {
        const hid = await newRecord();
        const locked = await bulk(editor, [hid], [{ field: "locked", operation: "set", value: "HACK" }], true);
        expect(locked.statusCode).toBe(400);
        expect(locked.body).toContain("The field locked cannot be edited in bulk");

        const note = await bulk(editor, [hid], [{ field: "note", operation: "set", value: "changed" }], true);
        expect(note.statusCode).toBe(200);
        expect(note.json<{ changes: Record<string, Record<string, unknown>> }>().changes[hid]).toEqual({ note: { before: "n", after: "changed" } });
    });

    it("builds the offer again for a new schema of the same entity, as after a field change or a reload", () => {
        const title = { ...ConfigurationGenerator.fields.fieldString(), name: "title" };
        const extra = { ...ConfigurationGenerator.fields.fieldString(), name: "extra" };
        const blocksOf = (fields: ISchema): Array<string> => {
            const form = BulkOperationService.getInstance().getBulkFormSchema(new ContentSchema(fields, "bulkoffer", "holder"));
            return Object.keys(form.getDefinition().operations.items["fields"] as ISchema).sort();
        };
        expect(blocksOf({ title })).toEqual(["title"]);
        expect(blocksOf({ title, extra })).toEqual(["extra", "title"]);
    });

    it("runs an offered operation as before", async () => {
        const hid = await newRecord();
        const started = await bulk(admin, [hid], [{ field: "tags", operation: "addItems", value: ["b"] }, { field: "note", operation: "append", value: "!" }], false);
        expect(started.statusCode).toBe(202);
        const state = await waitRun(String(started.json<IValues>().runId));
        expect({ status: state?.status, failed: state?.failed }).toEqual({ status: "done", failed: 0 });
        const after = await stored(hid);
        expect(after?.tags).toEqual(["a", "b"]);
        expect(after?.note).toBe("n!");
    });
});
