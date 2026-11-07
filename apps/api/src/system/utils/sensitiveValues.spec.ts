import TestSetup from "../../../test/TestSetup.js";
import userDevicesLoggedInSystemConfiguration from "../user/UserDevicesLoggedInSystemConfigurations.js";
import SchemaService from "../schemas/SchemaService.js";
import Schema from "../schemas/Schema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import { assertCoreCredentialsSensitive, changedSensitivePaths, sensitivePaths, sensitiveValuePaths, stripSensitive } from "./sensitiveValues.js";

/**
 * @file Specs of the credential walk (sensitiveValues.ts): the core's credential fields carry the
 * `sensitive` flag, a write's changed credentials are named by path, and the credentials of
 * populated documents are found by the type their own `_hid` names. In a content record, a populated
 * document nested deeper than the walk goes is left out with its credentials, never passed on
 * unwalked; a configuration's deep parts are kept. A content record's own value nested deeper,
 * with no record in it, is kept whole and unwalked, also a list of 130,000 items down there, which
 * the check for a record used to spread onto the stack. A sensitive field below a keyValue's items,
 * and a sensitive items field itself, is found in every entry, also in a list of keyValues and a
 * keyValue of keyValues. Before, the walk looked for it under the keyValue's own name and never
 * found it, so every read handed it out.
 */

const USER = "Content__system__users.6a0c33d84e5a9e3f1c2b7d10";
const AUTHOR = "Content__system__users.6a0c33d84e5a9e3f1c2b7d14";
const NESTED = "Content__sensitive__nested";
const NESTED_HID = `${NESTED}.6aec54a0568208201450e14b`;

const field = (name: string, fieldType: string, extra: Record<string, unknown> = {}): IField => ({
    type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name, label: name, fieldType, optional: true, ...extra,
});
const secretField = (): IField => field("secret", "string", { sensitive: true });
const secretDocument = (name: string): IField => field(name, "document", { fields: { secret: secretField(), note: field("note", "string") } });

/**
 * A record type with a sensitive field in a list's documents, in a keyValue's documents, in the
 * documents of a list of keyValues, and as the items of a keyValue, of a keyValue of keyValues and
 * of a list.
 */
const nestedSecrets = (): Schema => new Schema(NESTED).load({
    title: field("title", "string"),
    rowsSec: field("rowsSec", "multiple", { items: secretDocument("row") }),
    kvSec: field("kvSec", "keyValue", { items: secretDocument("entry") }),
    lkvSec: field("lkvSec", "multiple", { items: field("innerKvSec", "keyValue", { items: secretDocument("entry") }) }),
    kvSecStr: field("kvSecStr", "keyValue", { items: secretField() }),
    kvkvSecStr: field("kvkvSecStr", "keyValue", { items: field("innerKvSecStr", "keyValue", { items: secretField() }) }),
    lSecStr: field("lSecStr", "multiple", { items: secretField() }),
});

/** A record of `nestedSecrets` with a secret at every place, a keyValue key named like an Object.prototype member included. */
const nestedValues = (): IValues => ({
    _hid: NESTED_HID,
    title: "secrets",
    rowsSec: [{ secret: "S-ROWS", note: "n" }],
    kvSec: { a: { secret: "S-KV-TOP", note: "n" }, toString: { secret: "S-KV-PROTO", note: "p" } },
    lkvSec: [{ b: { secret: "S-LKV-NESTED", note: "n" } }],
    kvSecStr: { openai: "S-KV-STR", "0": "S-KV-ZERO" },
    kvkvSecStr: { x: { y: "S-KVKV-STR" } },
    lSecStr: ["S-L-STR"],
});

describe("sensitiveValues: the credential walk", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        // The test setup leaves out the device sessions; bootstrap registers them like this.
        userDevicesLoggedInSystemConfiguration();
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("passes the boot assertion on the core's own system configurations", () => {
        expect(() => assertCoreCredentialsSensitive()).not.toThrow();
    });

    it("names exactly the credential of each core entity", () => {
        const pathsOf = (schemaName: string) => {
            const schema = SchemaService.getInstance().getSchemaGeneric(schemaName);
            return schema ? sensitivePaths(schema).map((path) => path.join(".")) : undefined;
        };

        expect(pathsOf("Content__system__users")).toEqual(["password"]);
        expect(pathsOf("Content__system__userApiKeys")).toEqual(["secret"]);
        expect(pathsOf("Content__system__userDevicesLoggedIn")).toEqual(["refreshToken"]);
    });

    it("names the credentials a write changed, of the record itself only", () => {
        const users = SchemaService.getInstance().getSchemaGeneric("Content__system__users");
        const before: IValues = { _hid: USER, password: "old", realName: "Ada" };
        const after: IValues = { _hid: USER, password: "new", realName: "Ada Lovelace", manager: { _hid: AUTHOR, password: "other" } };

        expect(changedSensitivePaths(users, before, after)).toEqual(["password"]);
        expect(changedSensitivePaths(users, undefined, after)).toEqual(["password"]);
        expect(changedSensitivePaths(users, before, { ...before, realName: "Ada Lovelace" })).toEqual([]);
        expect(changedSensitivePaths(undefined, before, after)).toEqual([]);
    });

    it("finds the credentials of populated documents by the type their own _hid names, a _hid without an id included", () => {
        const values: IValues = {
            _hid: "Content__shop__orders.6a0c33d84e5a9e3f1c2b7d11",
            author: { _hid: AUTHOR, realName: "Ada", password: "hash" },
            namedByType: { _hid: "Content__system__users", password: "hash" },
        };

        expect(sensitiveValuePaths(undefined, values)).toEqual([["author", "password"], ["namedByType", "password"]]);
    });

    it("leaves out a populated document nested deeper than the walk goes, its credentials with it", () => {
        const ORDER = "Content__shop__orders.6a0c33d84e5a9e3f1c2b7d11";
        /** `leaf` placed `depth` steps below the top, each step a document's `parent`. */
        const nested = (depth: number, leaf: IValues): IValues => {
            let value = leaf;
            for (let index = 0; index < depth; index++) {
                value = { _hid: ORDER, title: `o${index}`, parent: value };
            }
            return value;
        };
        const author: IValues = { _hid: AUTHOR, realName: "Ada", password: "hash" };

        for (const depth of [33, 40]) {
            const stripped = JSON.stringify(stripSensitive(undefined, nested(depth, author)));
            expect([depth, stripped.includes("hash"), stripped.includes(AUTHOR)]).toEqual([depth, false, false]);
        }
        // A list whose items sit below the depth goes as a whole: an item alone cannot leave a hole.
        const inList = JSON.stringify(stripSensitive(undefined, nested(31, { _hid: ORDER, title: "list", authors: [author] })));
        expect(inList).not.toContain("hash");
        expect(inList).toContain("\"title\":\"list\"");
        // Within the depth, the document stays and loses only its credential.
        const within = JSON.stringify(stripSensitive(undefined, nested(32, author)));
        expect([within.includes("Ada"), within.includes("hash")]).toEqual([true, false]);
    });

    it("keeps a content record's own value nested deeper than the walk goes, whole and unwalked, when no record is in it", () => {
        /** A JSON value nesting `levels` documents, the leaf `leaf`. */
        const nested = (levels: number, leaf: unknown = "leaf"): unknown => levels === 0 ? leaf : { next: nested(levels - 1, leaf) };
        const order: IValues = {
            _hid: "Content__shop__orders.6a0c33d84e5a9e3f1c2b7d11",
            data: { payload: nested(40), rows: [nested(38), "plain"] },
        };

        expect(sensitiveValuePaths(undefined, order)).toEqual([]);
        expect(stripSensitive(undefined, order)).toBe(order);

        // A populated user below the depth in the same value still goes, and only that part.
        const withUser: IValues = { ...order, deep: nested(35, { _hid: AUTHOR, realName: "Ada", password: "hash" }) };
        const stripped = stripSensitive(undefined, withUser);
        expect(JSON.stringify(stripped)).not.toContain("hash");
        expect(JSON.stringify(stripped)).not.toContain(AUTHOR);
        expect(stripped.data).toBe(order.data);
    });

    it("keeps a content record's own list of 130,000 numbers nested 34 deep, without a stack overflow", () => {
        /** A JSON value nesting `levels` documents, the leaf `leaf`. */
        const nested = (levels: number, leaf: unknown): unknown => levels === 0 ? leaf : { next: nested(levels - 1, leaf) };
        const list = Array.from({ length: 130_000 }, (_, index) => index % 10);
        const order: IValues = { _hid: "Content__shop__orders.6a0c33d84e5a9e3f1c2b7d11", data: { blob: nested(34, list) } };

        expect(sensitiveValuePaths(undefined, order)).toEqual([]);
        expect(stripSensitive(undefined, order)).toBe(order);
    });

    it("keeps what a configuration nests below the depth (the own values of the records a config populate places nest to 47 in the his configuration)", () => {
        let entity: IValues = { _hid: "Field__string.6a0c33d84e5a9e3f1c2b7d12", name: "leaf" };
        for (let index = 0; index < 40; index++) {
            entity = { _hid: "Entity.6a0c33d84e5a9e3f1c2b7d13", name: `e${index}`, defaultMenu: entity };
        }

        expect(sensitiveValuePaths(undefined, entity)).toEqual([]);
        expect(stripSensitive(undefined, entity)).toBe(entity);
    });

    it("strips a sensitive field below a keyValue's items, and a sensitive items field, in every entry, also in a list of keyValues and a keyValue of keyValues", () => {
        const schema = nestedSecrets();
        const values = nestedValues();

        // Queries, sorts and bulk operations name a secret below a keyValue by the keyValue: its keys come first.
        expect(sensitivePaths(schema).map((path) => path.join("."))).toEqual(["rowsSec.secret", "kvSec", "lkvSec", "kvSecStr", "kvkvSecStr", "lSecStr"]);
        expect(sensitiveValuePaths(schema, values).map((path) => path.join(".")).sort()).toEqual([
            "kvSec.a.secret", "kvSec.toString.secret", "kvSecStr.0", "kvSecStr.openai", "kvkvSecStr.x.y", "lSecStr", "lkvSec.0.b.secret", "rowsSec.0.secret",
        ]);
        // Every secret goes, every other value stays; a list of secrets goes as a whole.
        expect(stripSensitive(schema, values)).toEqual({
            _hid: NESTED_HID,
            title: "secrets",
            rowsSec: [{ note: "n" }],
            kvSec: { a: { note: "n" }, toString: { note: "p" } },
            lkvSec: [{ b: { note: "n" } }],
            kvSecStr: {},
            kvkvSecStr: { x: {} },
        });
        expect(values.kvSec).toEqual({ a: { secret: "S-KV-TOP", note: "n" }, toString: { secret: "S-KV-PROTO", note: "p" } });
    });

    it("names a changed secret below a keyValue's items by its path, a new entry's included", () => {
        const schema = nestedSecrets();
        const before = nestedValues();
        const after: IValues = {
            ...before,
            lkvSec: [{ b: { secret: "S-LKV-CHANGED", note: "n" } }],
            kvSecStr: { openai: "S-KV-STR-CHANGED", "0": "S-KV-ZERO" },
            kvSec: { ...(before.kvSec as IValues), c: { secret: "S-KV-NEW", note: "n" } },
        };

        expect(changedSensitivePaths(schema, before, after)).toEqual(["kvSec.c.secret", "lkvSec.0.b.secret", "kvSecStr.openai"]);
        expect(changedSensitivePaths(schema, before, { ...before, kvSec: { ...(before.kvSec as IValues), a: { secret: "S-KV-TOP", note: "changed" } } })).toEqual([]);
        expect(changedSensitivePaths(schema, undefined, before).sort()).toEqual([
            "kvSec.a.secret", "kvSec.toString.secret", "kvSecStr.0", "kvSecStr.openai", "kvkvSecStr.x.y", "lSecStr", "lkvSec.0.b.secret", "rowsSec.0.secret",
        ]);
    });
});
