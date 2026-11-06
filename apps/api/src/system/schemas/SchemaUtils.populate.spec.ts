import { jest } from "@jest/globals";
import type { IField } from "../fields/Field.js";
import BaseCollection from "../fields/BaseCollection.js";
import Resolver from "../resolver/Resolver.js";
import Schema from "./Schema.js";
import { populateByLevel, populateByPath } from "./SchemaUtils.js";

/**
 * @file Populate follows references only: populateByPath resolves the hid at a requested path only
 * where the schema makes it a reference (reference, referenceMultiple, referenceBackwards, asset),
 * never a hid-shaped string held by a string, a document's text, a list or keyValue of strings or
 * an unknown value; populateByLevel walks a field's own shape (`items`, `fields`) only on fields,
 * never on a record whose fields happen to be called `fieldType` and `items`. A path names every
 * entry of a keyValue by the keyValue's name (`kvRefs`), or one entry by its key (`kvRefs.b`).
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const SECRET = "Content__populate__secret.6ae9cd40e1b4e298bfcb13ec";
const SECRET_TITLE = "TOP-SECRET-VALUE";

const field = (name: string, fieldType: string, extra: Record<string, unknown> = {}): IField => ({
    type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra,
});
const text = (name: string): IField => field(name, "string");
const reference = (name: string): IField => field(name, "reference", { reference: { type: "Content__populate__secret" } });

const secretSchema = new Schema("Content__populate__secret").load({ title: text("title") });

/** Every hid the populate asks for resolves to the secret record. */
function resolveToSecret() {
    const secret = new BaseCollection({ _hid: SECRET, title: SECRET_TITLE }, secretSchema);
    return jest.spyOn(Resolver, "resolve").mockImplementation((async () => secret) as unknown as typeof Resolver.resolve);
}

describe("populate follows references only", () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe("populateByPath", () => {
        const holderSchema = new Schema("Content__populate__holder").load({
            text: text("text"),
            doc: field("doc", "document", { fields: { inner: text("inner") } }),
            strings: field("strings", "multiple", { items: text("strings") }),
            kv: field("kv", "keyValue", { items: text("kv") }),
            unk: field("unk", "unknown"),
            rows: field("rows", "multiple", { items: field("row", "document", { fields: { note: text("note"), ref: reference("ref") } }) }),
            ref: reference("ref"),
            linked: field("linked", "multiple", { items: reference("linked") }),
            kvRefs: field("kvRefs", "keyValue", { items: reference("kvRefs") }),
            file: field("file", "asset", { assetType: "AssetType.6b0000000000000000000120" }),
        });
        const holder = (): BaseCollection => new BaseCollection({
            _hid: "Content__populate__holder.6ae9cd408e3eabb0def59282",
            text: SECRET,
            doc: { inner: SECRET },
            strings: [SECRET, "plain"],
            kv: { a: SECRET },
            unk: SECRET,
            rows: [{ note: SECRET, ref: SECRET }],
            ref: SECRET,
            linked: [SECRET],
            kvRefs: { a: SECRET },
            file: SECRET,
        }, holderSchema);

        it("leaves a hid in a field that is no reference as it is", async () => {
            const resolve = resolveToSecret();
            const populated = await populateByPath({
                populate: ["text", "doc.inner", "strings", "kv", "kv.a", "unk", "rows.note", "_hid"],
                data: holder(),
            });

            expect(populated.text).toBe(SECRET);
            expect(populated.doc).toEqual({ inner: SECRET });
            expect(populated.strings).toEqual([SECRET, "plain"]);
            expect(populated.kv).toEqual({ a: SECRET });
            expect(populated.unk).toBe(SECRET);
            expect(populated.rows).toEqual([{ note: SECRET, ref: SECRET }]);
            expect(populated._hid).toBe("Content__populate__holder.6ae9cd408e3eabb0def59282");
            expect(resolve).not.toHaveBeenCalled();
        });

        it("still populates a reference wherever it sits, and an asset", async () => {
            resolveToSecret();
            const populated = await populateByPath({
                populate: ["ref", "rows.ref", "linked", "kvRefs", "file"],
                data: holder(),
            });
            const secret = { _hid: SECRET, title: SECRET_TITLE, _label: SECRET_TITLE };

            expect(populated.ref).toEqual(secret);
            expect(populated.rows).toEqual([{ note: SECRET, ref: secret }]);
            expect(populated.linked).toEqual([secret]);
            expect(populated.kvRefs).toEqual({ a: secret });
            expect(populated.file).toEqual(secret);
        });

        it("populates one entry of a keyValue by its key, and every entry by the keyValue's name", async () => {
            resolveToSecret();
            const twoEntries = (): BaseCollection => new BaseCollection({ ...holder().values, kvRefs: { a: SECRET, b: SECRET } }, holderSchema);
            const secret = { _hid: SECRET, title: SECRET_TITLE, _label: SECRET_TITLE };

            expect((await populateByPath({ populate: ["kvRefs.b"], data: twoEntries() })).kvRefs).toEqual({ a: SECRET, b: secret });
            expect((await populateByPath({ populate: ["kvRefs"], data: twoEntries() })).kvRefs).toEqual({ a: secret, b: secret });
        });
    });

    describe("populateByLevel", () => {
        it("does not walk a record's fields called fieldType and items as a field's shape", async () => {
            const resolve = resolveToSecret();
            const shapedSchema = new Schema("Content__populate__shaped").load({
                fieldType: text("fieldType"),
                items: text("items"),
                fields: field("fields", "keyValue", { items: text("fields") }),
            });
            const shaped = new BaseCollection({
                _hid: "Content__populate__shaped.6ae9cd4031f96ee740759bb2",
                fieldType: "multiple",
                items: SECRET,
            }, shapedSchema);
            const asDocument = new BaseCollection({
                _hid: "Content__populate__shaped.6ae9cd41c9b4ce19a9327806",
                fieldType: "document",
                fields: { inner: SECRET },
            }, shapedSchema);

            expect((await populateByLevel({ maxLevel: 2, data: shaped })).items).toBe(SECRET);
            expect((await populateByLevel({ maxLevel: 2, data: asDocument })).fields).toEqual({ inner: SECRET });
            expect(resolve).not.toHaveBeenCalled();
        });
    });
});
