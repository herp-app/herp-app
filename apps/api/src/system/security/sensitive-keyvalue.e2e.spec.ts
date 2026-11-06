import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import type { IAccount, RolePermission } from "../../../test/restHarness.js";
import TestSetup from "../../../test/TestSetup.js";
import { buildRestApp, createAccount, hidOf, installViaRest, signedInject, useSameRealmStructuredClone } from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import ContentService from "../content/ContentService.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import { changedSensitivePaths, stripSensitive } from "../utils/sensitiveValues.js";

/**
 * @file A field flagged `sensitive` below a keyValue's items, and a sensitive items field itself,
 * never leaves the core, on the content API with an in-memory Mongo: not in the answer of a write,
 * a single read, the list, the read of a restricted reader, stripSensitive (the content bus, the
 * search index) or a bulk dry run, also in a list of keyValues and next to a list of documents
 * with a secret. A write's changed secret is named by its path. No list is filtered or sorted by
 * such a secret: a sort on it would order the rows by the secret. Before, the walk looked for the
 * secret under the keyValue's own name and never found it, so every read handed it out; a bulk dry
 * run showed the stored secrets of a list it set, and a sort through a list index or a keyValue key
 * ordered the rows by them. A bulk edit of a keyValue itself is refused, as the bulk form never
 * offers one.
 */

const BUNDLE = "Bundle.6aec54a2e0e1f16bf51ca5a4";
const HOLDER_ENTITY = "Entity.6aec54a2f2f341f0a09b8403";
const F = {
    title: "Field__string.6aec54a2410b060045afc541",
    note: "Field__string.6aec54a3ff17e71295e65467",
    secret: "Field__string.6aec54a33df4855ea2f97889",
    secDoc: "Field__document.6aec54a33ad8e058642fcf04",
    kvSec: "Field__keyValue.6aec54a3db0656739de4f33e",
    innerKvSec: "Field__keyValue.6aec54a3b9b73c6094f1bc58",
    lkvSec: "Field__multiple.6aec54a41fe2f7c6be1bbf59",
    rowsSec: "Field__multiple.6aec54a48172707496bdab5c",
    kvSecStr: "Field__keyValue.6aec54a400abefb188ac1bbc",
    lSecStr: "Field__multiple.6aec54a46e2ec1d7ed658e01",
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
    { _hid: BUNDLE, type: "bundle", name: "senskv", label: "Sensitive keyValues" },
    field(F.title, "title", "string"),
    field(F.note, "note", "string"),
    field(F.secret, "secret", "string", { sensitive: true }),
    field(F.secDoc, "secDoc", "document", { fields: { secret: F.secret, note: F.note } }),
    field(F.kvSec, "kvSec", "keyValue", { items: F.secDoc }),
    field(F.innerKvSec, "innerKvSec", "keyValue", { items: F.secDoc }),
    field(F.lkvSec, "lkvSec", "multiple", { items: F.innerKvSec }),
    field(F.rowsSec, "rowsSec", "multiple", { items: F.secDoc }),
    field(F.kvSecStr, "kvSecStr", "keyValue", { items: F.secret }),
    field(F.lSecStr, "lSecStr", "multiple", { items: F.secret }),
    {
        _hid: HOLDER_ENTITY, type: "entity", bundle: BUNDLE, name: "holder", label: "Holder",
        fields: { ...SYSTEM_FIELDS, title: F.title, rowsSec: F.rowsSec, kvSec: F.kvSec, lkvSec: F.lkvSec, kvSecStr: F.kvSecStr, lSecStr: F.lSecStr },
    },
];

const SECRETS = ["S-ROWS", "S-KV-TOP", "S-KV-PROTO", "S-LKV-NESTED", "S-KV-STR", "S-L-STR"];
/** The secrets `text` holds. */
const leaked = (text: string): Array<string> => SECRETS.filter((secret) => text.includes(secret));

describe("a sensitive field inside a keyValue never leaves the core", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    let reader: IAccount;
    let hid = "";
    /** The answer of the write that created the record with the secrets. */
    let postedBody = "";

    for (const configuration of CONFIGURATIONS) {
        test.addConfiguration(configuration as never);
    }

    useSameRealmStructuredClone();

    /** The list of holders as `account` reads it, `query` appended to the url. */
    const list = (account: IAccount, query: string = ""): ReturnType<typeof signedInject> =>
        signedInject(app, account.key, "GET", `/api/content/senskv/holder${query}`);

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        app = await buildRestApp();
        ({ admin } = await installViaRest(app));
        const permission: RolePermission = { label: "Holders", type: "allow", schema: "Content__senskv__holder", actions: ["read"] };
        const role = await signedInject(app, admin.key, "POST", "/api/content/system/roles", { title: "holderReader", type: "custom", permissions: [permission] });
        expect(role.statusCode).toBe(200);
        reader = await createAccount("holderReader", [hidOf(role.json<IValues>()._hid)], admin.hid);

        const posted = await signedInject(app, admin.key, "POST", "/api/content/senskv/holder", {
            title: "secrets",
            rowsSec: [{ secret: "S-ROWS", note: "n" }],
            kvSec: { a: { secret: "S-KV-TOP", note: "n" }, toString: { secret: "S-KV-PROTO", note: "p" } },
            lkvSec: [{ b: { secret: "S-LKV-NESTED", note: "n" } }],
            kvSecStr: { openai: "S-KV-STR", "0": "S-KV-STR" },
            lSecStr: ["S-L-STR"],
        });
        expect(posted.statusCode).toBe(200);
        postedBody = posted.body;
        hid = hidOf(posted.json<IValues>()._hid);
    }, 600000);

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("strips the secrets from the write's answer, a single read, the list, a restricted reader's read and stripSensitive, and keeps every other value", async () => {
        expect(leaked(postedBody)).toEqual([]);
        // The store keeps every secret.
        const stored = await MongoAdapter.getInstance().getNativeDb().collection("senskv__holder").findOne({ title: "secrets" });
        expect(leaked(JSON.stringify(stored))).toEqual(SECRETS);

        const single = await signedInject(app, admin.key, "GET", `/api/content/senskv/holder/${hid}`);
        expect({ status: single.statusCode, leaked: leaked(single.body) }).toEqual({ status: 200, leaked: [] });
        const body = single.json<IValues>();
        const kept: Array<unknown> = [[{ note: "n" }], { a: { note: "n" }, toString: { note: "p" } }, [{ b: { note: "n" } }], {}, undefined];
        expect([body.rowsSec, body.kvSec, body.lkvSec, body.kvSecStr, body.lSecStr]).toEqual(kept);

        for (const account of [admin, reader]) {
            const rows = await list(account);
            expect({ status: rows.statusCode, leaked: leaked(rows.body) }).toEqual({ status: 200, leaked: [] });
        }
        const asReader = await signedInject(app, reader.key, "GET", `/api/content/senskv/holder/${hid}`);
        expect({ status: asReader.statusCode, leaked: leaked(asReader.body) }).toEqual({ status: 200, leaked: [] });

        const schema = ContentService.getInstance().getContentSchemaByName("senskv", "holder");
        const loaded = (await ContentService.getInstance().getByNameAndId({ bundle: "senskv", entity: "holder", id: hid })).cloneValues();
        expect(leaked(JSON.stringify(loaded))).toEqual(SECRETS);
        expect(leaked(JSON.stringify(stripSensitive(schema, loaded)))).toEqual([]);
    });

    it("names a changed secret below a keyValue's items by its path", async () => {
        const schema = ContentService.getInstance().getContentSchemaByName("senskv", "holder");
        const before = (await ContentService.getInstance().getByNameAndId({ bundle: "senskv", entity: "holder", id: hid })).cloneValues();
        const after: IValues = { ...before, lkvSec: [{ b: { secret: "S-LKV-CHANGED", note: "n" } }], kvSecStr: { ...(before.kvSecStr as IValues), openai: "S-KV-STR-CHANGED" } };

        expect(changedSensitivePaths(schema, before, after)).toEqual(["lkvSec.0.b.secret", "kvSecStr.openai"]);
    });

    it("refuses a filter and drops a sort on such a secret, through a keyValue key or a list index", async () => {
        for (const [title, secret] of [["high", "Z"], ["low", "A"]] as const) {
            const created = await signedInject(app, admin.key, "POST", "/api/content/senskv/holder", {
                title, rowsSec: [{ secret, note: "n" }], kvSec: { a: { secret, note: "n" } }, lkvSec: [{ b: { secret, note: "n" } }], kvSecStr: { openai: secret }, lSecStr: [secret],
            });
            expect(created.statusCode).toBe(200);
        }
        const titles = async (sort: Record<string, 1 | -1>): Promise<Array<string>> => {
            const rows = await list(admin, `?filter=${encodeURIComponent(JSON.stringify({ fields: { title: { $in: ["low", "high"] } } }))}&sort=${encodeURIComponent(JSON.stringify(sort))}`);
            expect(rows.statusCode).toBe(200);
            return rows.json<IListResponse<IValues>>().data.map((row) => String(row.title));
        };

        // The rows follow a sort on a value anyone may read, but not one on a secret: that sort is dropped.
        expect([await titles({ title: 1 }), await titles({ title: -1 })]).toEqual([["high", "low"], ["low", "high"]]);
        for (const key of ["kvSec.a.secret", "lkvSec.0.b.secret", "lkvSec.b.secret", "kvSecStr.openai", "lSecStr", "rowsSec.0.secret", "rowsSec.secret"]) {
            const [ascending, descending] = [await titles({ [key]: 1 }), await titles({ [key]: -1 })];
            expect({ key, same: ascending.join() === descending.join() }).toEqual({ key, same: true });
        }

        for (const fields of [{ lSecStr: { $in: ["A"] } }, { kvSecStr: { $exists: true } }, { "kvSec.a.secret": { $eq: "A" } }, { "rowsSec.0.secret": { $eq: "A" } }]) {
            const refused = await list(admin, `?filter=${encodeURIComponent(JSON.stringify({ fields }))}`);
            expect({ fields, status: refused.statusCode }).toEqual({ fields, status: 400 });
        }
    });

    it("hides the change of a field that holds a secret in a bulk dry run", async () => {
        for (const [name, value] of [
            ["rowsSec", [{ secret: "S-NEW", note: "x" }]], ["lkvSec", [{ b: { secret: "S-NEW", note: "x" } }]], ["lSecStr", ["S-NEW"]],
        ] as const) {
            const bulk = await signedInject(app, admin.key, "POST", "/api/content/senskv/holder/bulk", { action: "update", hids: [hid], operations: [{ field: name, operation: "set", value }], dryRun: true });
            expect({ name, status: bulk.statusCode, leaked: leaked(bulk.body), shown: bulk.body.includes("S-NEW") }).toEqual({ name, status: 200, leaked: [], shown: false });
            const change = bulk.json<{ changes: Record<string, Record<string, unknown>> }>().changes[hid];
            expect({ name, change: change?.[name] }).toEqual({ name, change: { before: null, after: null } });
        }
        // The bulk form offers no keyValue, so a request for one is refused before any record is read.
        for (const [name, value] of [["kvSec", { a: { secret: "S-NEW", note: "x" } }], ["kvSecStr", { openai: "S-NEW" }]] as const) {
            const bulk = await signedInject(app, admin.key, "POST", "/api/content/senskv/holder/bulk", { action: "update", hids: [hid], operations: [{ field: name, operation: "set", value }], dryRun: true });
            expect({ name, status: bulk.statusCode, leaked: leaked(bulk.body), shown: bulk.body.includes("S-NEW") }).toEqual({ name, status: 400, leaked: [], shown: false });
        }
    });
});
