import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IAccount } from "../../../test/restHarness.js";
import TestSetup from "../../../test/TestSetup.js";
import { buildRestApp, hidOf, installViaRest, signedInject, useSameRealmStructuredClone } from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";

/**
 * @file A keyValue on the content API, stored in Mongo. Its entries keep their keys through create,
 * update, single read and list, also a key that looks like a number ("100", "7", "0") next to a text
 * key: the store keeps the keyValue a document, never a list, and a list of strings or of
 * references next to it stays a list. Before, the record was stored as a list of nulls with only
 * the last numeric entry, and the record and the whole list of its entity answered 400 for every
 * reader. The same for a keyValue of references. A populate path or a label
 * template may also name one entry by its key (`refs.k7`, `dmap.de.ref`, as the label service and
 * the web derive the paths of a reference template), next to the keyValue's own name, which names
 * every entry (`refs`, `dmap.ref`). A keyValue inside a list or inside another keyValue is stored
 * and read the same way: its entries are walked by the keyValue's items field. Before, the store
 * found no field for them, and every create and update of such a record answered 500. A key named
 * like an Object.prototype member (toString, valueOf, hasOwnProperty, constructor) is an entry like
 * any other there: before, the walk took the inherited member for a field, and the write answered 500.
 */

const BUNDLE = "Bundle.6aec34c25f6992486968df06";
const LEAF_ENTITY = "Entity.6aec34c2da70e097d9eb7823";
const HOLDER_ENTITY = "Entity.6aec34c248ed276ec8b6549c";
const LABELLED_ENTITY = "Entity.6aec34c3d9861fb4a7a534ad";
/** KeyValues inside a list and inside another keyValue. */
const NESTED_ENTITY = "Entity.6aec46d75339e6ccb8b1e1d4";
const F = {
    title: "Field__string.6aec34c3587359285e4fdc4c",
    entry: "Field__string.6aec34c3fc4a2b05e9759ab4",
    kvs: "Field__keyValue.6aec34c38ac593e6a6a3c315",
    ref: "Field__reference.6aec34c36e02740a860b09d0",
    refs: "Field__keyValue.6aec34c48e8ba5951b46bd52",
    entryDocument: "Field__document.6aec34c4188157d587f8b960",
    dmap: "Field__keyValue.6aec34c42662b2b2ec5eddd6",
    lines: "Field__multiple.6aec3aad4dbdb0fa174a9916",
    leaves: "Field__multiple.6aec3aad5de65cce2f032fc7",
    innerKv: "Field__keyValue.6aec46ca91b59ec864bb5c9f",
    kvkv: "Field__keyValue.6aec46cbeb262abe68c51304",
    lkv: "Field__multiple.6aec46cb8b012e1f66a3857a",
    lrefs: "Field__multiple.6aec46cbe1fa4451d7ae287c",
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
    { _hid: BUNDLE, type: "bundle", name: "kvkeys", label: "KeyValue keys" },
    field(F.title, "title", "string"),
    field(F.entry, "entry", "string"),
    field(F.kvs, "kvs", "keyValue", { items: F.entry }),
    field(F.ref, "ref", "reference", { reference: { type: "Content__kvkeys__leaf" } }),
    field(F.refs, "refs", "keyValue", { items: F.ref }),
    field(F.entryDocument, "entryDocument", "document", { fields: { ref: F.ref, note: F.entry } }),
    field(F.dmap, "dmap", "keyValue", { items: F.entryDocument }),
    field(F.lines, "lines", "multiple", { items: F.entry }),
    field(F.leaves, "leaves", "multiple", { items: F.ref }),
    field(F.innerKv, "innerKv", "keyValue", { items: F.entry }),
    field(F.kvkv, "kvkv", "keyValue", { items: F.innerKv }),
    field(F.lkv, "lkv", "multiple", { items: F.innerKv }),
    field(F.lrefs, "lrefs", "multiple", { items: F.refs }),
    { _hid: LEAF_ENTITY, type: "entity", bundle: BUNDLE, name: "leaf", label: "Leaf", fields: { ...SYSTEM_FIELDS, title: F.title } },
    { _hid: HOLDER_ENTITY, type: "entity", bundle: BUNDLE, name: "holder", label: "Holder", fields: { ...SYSTEM_FIELDS, title: F.title, kvs: F.kvs, refs: F.refs, lines: F.lines, leaves: F.leaves } },
    { _hid: NESTED_ENTITY, type: "entity", bundle: BUNDLE, name: "nested", label: "Nested", fields: { ...SYSTEM_FIELDS, title: F.title, kvkv: F.kvkv, lkv: F.lkv, lrefs: F.lrefs } },
    {
        _hid: LABELLED_ENTITY, type: "entity", bundle: BUNDLE, name: "labelled", label: "Labelled",
        defaultReferenceLabel: "{{context(referencedContent:/dmap.de.ref.title)}}",
        fields: { ...SYSTEM_FIELDS, title: F.title, refs: F.refs, dmap: F.dmap },
    },
];

/** The populate paths the web derives from a reference template: every proper prefix (as the label service does). */
function templatePaths(template: string): Array<string> {
    const paths = new Set<string>();
    for (const match of template.matchAll(/\{\{context\(referencedContent:\s*([^;)]+?)\s*\)\}\}/g)) {
        const parts = match[1].replace(/^\.?\//, "").split(/[./]/).filter(Boolean);
        for (let end = 1; end < parts.length; end += 1) {
            paths.add(parts.slice(0, end).join("."));
        }
    }
    return [...paths];
}

/** The type of each entry of a keyValue: "object" where it is populated, "string" where it is a hid. */
function entryKinds(value: unknown): Record<string, string> {
    return Object.fromEntries(Object.entries((value ?? {}) as IValues).map(([key, entry]) => [key, typeof entry]));
}

describe("a keyValue on the content API keeps its keys and can be named by them", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    let leafHid: string;
    let otherLeafHid: string;

    for (const configuration of CONFIGURATIONS) {
        test.addConfiguration(configuration as never);
    }

    useSameRealmStructuredClone();

    const get = async (url: string): Promise<{ status: number; body: IValues; text: string }> => {
        const answer = await signedInject(app, admin.key, "GET", url);
        return { status: answer.statusCode, body: answer.statusCode === 200 ? answer.json<IValues>() : {}, text: answer.statusCode === 200 ? "" : answer.body.slice(0, 300) };
    };
    const create = async (entity: string, payload: Record<string, unknown>): Promise<IValues> => {
        const created = await signedInject(app, admin.key, "POST", `/api/content/kvkeys/${entity}`, payload);
        expect({ status: created.statusCode, body: created.statusCode === 200 ? "" : created.body.slice(0, 300) }).toEqual({ status: 200, body: "" });
        return created.json<IValues>();
    };
    /** The record as Mongo holds it, past the adapter's conversion back. */
    const raw = async (collection: string, title: string): Promise<IValues | null> =>
        MongoAdapter.getInstance().getNativeDb().collection(collection).findOne({ title }) as Promise<IValues | null>;

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        app = await buildRestApp();
        ({ admin } = await installViaRest(app));
        leafHid = hidOf((await create("leaf", { title: "LEAF" }))._hid);
        otherLeafHid = hidOf((await create("leaf", { title: "OTHER" }))._hid);
    }, 600000);

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("stores a keyValue with keys that look like numbers as a document and reads every entry back, single and in the list", async () => {
        const kvs = { "100": "one hundred", "7": "seven", de: "German" };
        const refs = { "7": leafHid, "0": otherLeafHid, de: leafHid };
        const lists = { lines: ["a", "b"], leaves: [leafHid, otherLeafHid] };
        const posted = await create("holder", { title: "numeric keys", kvs, refs, ...lists });
        const hid = hidOf(posted._hid);
        expect([posted.kvs, posted.refs]).toEqual([kvs, refs]);

        // Stored as a document with every key, never as a list (a list of 101 nulls before); the lists stay lists.
        const stored = await raw("kvkeys__holder", "numeric keys");
        expect([Array.isArray(stored?.kvs), Array.isArray(stored?.refs), Array.isArray(stored?.lines), Array.isArray(stored?.leaves)]).toEqual([false, false, true, true]);
        expect([Object.keys(stored?.kvs as IValues).sort(), Object.keys(stored?.refs as IValues).sort()]).toEqual([["100", "7", "de"], ["0", "7", "de"]]);

        const single = await get(`/api/content/kvkeys/holder/${hid}`);
        expect({ status: single.status, text: single.text }).toEqual({ status: 200, text: "" });
        expect([single.body.kvs, single.body.refs, single.body.lines, single.body.leaves]).toEqual([kvs, refs, lists.lines, lists.leaves]);

        // An update keeps every entry too, an added numeric key included.
        const updatedKvs = { "100": "hundred", "7": "seven", de: "Deutsch", "2024": "year" };
        const updatedRefs = { "7": otherLeafHid, "0": otherLeafHid, de: leafHid, "12": leafHid };
        const updated = await signedInject(app, admin.key, "PUT", `/api/content/kvkeys/holder/${hid}`, { title: "numeric keys", kvs: updatedKvs, refs: updatedRefs });
        expect({ status: updated.statusCode, body: updated.statusCode === 200 ? "" : updated.body.slice(0, 300) }).toEqual({ status: 200, body: "" });
        const reread = await get(`/api/content/kvkeys/holder/${hid}`);
        expect(reread.status).toBe(200);
        expect([reread.body.kvs, reread.body.refs]).toEqual([updatedKvs, updatedRefs]);

        const list = await get("/api/content/kvkeys/holder");
        expect({ status: list.status, text: list.text }).toEqual({ status: 200, text: "" });
        const row = (list.body.data as Array<IValues>).find((entry) => hidOf(entry._hid) === hid);
        expect([row?.kvs, row?.refs]).toEqual([updatedKvs, updatedRefs]);

        // Every entry of the keyValue of references is populated by level and by its name, one by its key.
        const byLevel = await get(`/api/content/kvkeys/holder/${hid}?populateLevel=1`);
        expect(entryKinds(byLevel.body.refs)).toEqual({ "0": "object", "7": "object", "12": "object", de: "object" });
        const byName = await get(`/api/content/kvkeys/holder/${hid}?populate=refs`);
        expect(entryKinds(byName.body.refs)).toEqual({ "0": "object", "7": "object", "12": "object", de: "object" });
        const byKey = await get(`/api/content/kvkeys/holder/${hid}?populate=refs.7`);
        expect(entryKinds(byKey.body.refs)).toEqual({ "0": "string", "7": "object", "12": "string", de: "string" });
    });

    it("keeps a keyValue with text keys only as it was", async () => {
        const kvs = { q100: "one hundred", de: "German" };
        const posted = await create("holder", { title: "text keys", kvs, refs: { de: leafHid } });
        const single = await get(`/api/content/kvkeys/holder/${hidOf(posted._hid)}`);
        expect(single.status).toBe(200);
        expect([single.body.kvs, single.body.refs]).toEqual([kvs, { de: leafHid }]);
    });

    it("stores a list of keyValues and a keyValue of keyValues, with a key \"0\" and text keys, and reads every entry back", async () => {
        const kvkv = { "0": { "0": "zero", de: "German" }, en: { "7": "seven", fr: "French" } };
        const lkv = [{ "0": "zero", de: "German" }, { en: "English" }];
        const lrefs = [{ "0": leafHid, de: otherLeafHid }, { en: leafHid }];
        const posted = await create("nested", { title: "nested keyValues", kvkv, lkv, lrefs });
        const hid = hidOf(posted._hid);
        expect([posted.kvkv, posted.lkv, posted.lrefs]).toEqual([kvkv, lkv, lrefs]);

        // Stored with every key: a keyValue stays a document, also inside a list or another keyValue.
        const stored = await raw("kvkeys__nested", "nested keyValues");
        expect([Array.isArray(stored?.kvkv), Array.isArray(stored?.lkv), Array.isArray(stored?.lrefs)]).toEqual([false, true, true]);
        expect([Object.keys(stored?.kvkv as IValues).sort(), Object.keys((stored?.kvkv as Record<string, IValues>)["0"]).sort()]).toEqual([["0", "en"], ["0", "de"]]);

        const single = await get(`/api/content/kvkeys/nested/${hid}`);
        expect({ status: single.status, text: single.text }).toEqual({ status: 200, text: "" });
        expect([single.body.kvkv, single.body.lkv, single.body.lrefs]).toEqual([kvkv, lkv, lrefs]);

        // An update with an added entry in every keyValue keeps all of them. It merges a keyValue with
        // its stored entries (see FieldKeyValue), also inside another keyValue: `en.fr` stays.
        const updatedKvkv = { "0": { "0": "null", de: "Deutsch", "12": "twelve" }, en: { "7": "seven" }, "2024": { x: "year" } };
        const mergedKvkv = { ...updatedKvkv, en: { "7": "seven", fr: "French" } };
        const updatedLkv = [{ "0": "null", de: "Deutsch" }, { en: "English", "5": "five" }, { "0": "third" }];
        const updatedLrefs = [{ "0": otherLeafHid, de: leafHid, "3": leafHid }];
        const updated = await signedInject(app, admin.key, "PUT", `/api/content/kvkeys/nested/${hid}`, { title: "nested keyValues", kvkv: updatedKvkv, lkv: updatedLkv, lrefs: updatedLrefs });
        expect({ status: updated.statusCode, body: updated.statusCode === 200 ? "" : updated.body.slice(0, 300) }).toEqual({ status: 200, body: "" });
        const reread = await get(`/api/content/kvkeys/nested/${hid}`);
        expect({ status: reread.status, text: reread.text }).toEqual({ status: 200, text: "" });
        expect([reread.body.kvkv, reread.body.lkv, reread.body.lrefs]).toEqual([mergedKvkv, updatedLkv, updatedLrefs]);

        const list = await get("/api/content/kvkeys/nested");
        expect({ status: list.status, text: list.text }).toEqual({ status: 200, text: "" });
        const row = (list.body.data as Array<IValues>).find((entry) => hidOf(entry._hid) === hid);
        expect([row?.kvkv, row?.lkv, row?.lrefs]).toEqual([mergedKvkv, updatedLkv, updatedLrefs]);

        // The references in a list of keyValues are populated by level, every entry.
        const byLevel = await get(`/api/content/kvkeys/nested/${hid}?populateLevel=1`);
        expect((byLevel.body.lrefs as Array<IValues>).map(entryKinds)).toEqual([{ "0": "object", "3": "object", de: "object" }]);
    });

    it("stores and reads keys named like Object.prototype members (toString, valueOf, hasOwnProperty, constructor) in a list of keyValues, a keyValue of keyValues and a list of keyValues of references", async () => {
        // No object here holds both a "constructor" and a "valueOf" entry: Mongoose copies such an
        // object without its "constructor" entry when it stores it.
        const kvkv: Record<string, Record<string, string>> = { toString: { constructor: "c", hasOwnProperty: "h" }, en: { valueOf: "v", toString: "t" } };
        const lkv: Array<Record<string, string>> = [{ toString: "t", constructor: "c" }, { valueOf: "v", hasOwnProperty: "h" }];
        const lrefs: Array<Record<string, string>> = [{ toString: leafHid, constructor: otherLeafHid }, { valueOf: leafHid, hasOwnProperty: otherLeafHid }];
        const posted = await create("nested", { title: "prototype keys", kvkv, lkv, lrefs });
        const hid = hidOf(posted._hid);
        expect([posted.kvkv, posted.lkv, posted.lrefs]).toEqual([kvkv, lkv, lrefs]);

        // Stored with every key as an own key of a document; a list stays a list.
        const stored = await raw("kvkeys__nested", "prototype keys");
        const entryOf = (value: unknown, key: string): unknown => (value as Record<string, unknown>)[key];
        const keysOf = (value: unknown): Array<string> => Object.keys(value as IValues).sort();
        expect([Array.isArray(stored?.kvkv), Array.isArray(stored?.lkv), Array.isArray(stored?.lrefs), typeof entryOf(stored?.kvkv, "toString")]).toEqual([false, true, true, "object"]);
        expect([keysOf(stored?.kvkv), keysOf(entryOf(stored?.kvkv, "toString")), keysOf(entryOf(stored?.kvkv, "en"))]).toEqual([["en", "toString"], ["constructor", "hasOwnProperty"], ["toString", "valueOf"]]);
        expect([...(stored?.lkv as Array<IValues>).map(keysOf), ...(stored?.lrefs as Array<IValues>).map(keysOf)])
            .toEqual([["constructor", "toString"], ["hasOwnProperty", "valueOf"], ["constructor", "toString"], ["hasOwnProperty", "valueOf"]]);

        const single = await get(`/api/content/kvkeys/nested/${hid}`);
        expect({ status: single.status, text: single.text }).toEqual({ status: 200, text: "" });
        expect([single.body.kvkv, single.body.lkv, single.body.lrefs]).toEqual([kvkv, lkv, lrefs]);

        // An update adds such keys too. The keyValue merges with its stored entries (see FieldKeyValue).
        const updatedKvkv: Record<string, Record<string, string>> = { toString: { hasOwnProperty: "h2" }, valueOf: { constructor: "c2" } };
        const mergedKvkv: Record<string, Record<string, string>> = { toString: { constructor: "c", hasOwnProperty: "h2" }, en: { valueOf: "v", toString: "t" }, valueOf: { constructor: "c2" } };
        const updatedLkv: Array<Record<string, string>> = [{ toString: "t2", constructor: "c" }, { valueOf: "v", hasOwnProperty: "h2" }];
        const updatedLrefs: Array<Record<string, string>> = [{ toString: otherLeafHid, constructor: otherLeafHid }, { valueOf: leafHid, hasOwnProperty: leafHid, toString: otherLeafHid }];
        const updated = await signedInject(app, admin.key, "PUT", `/api/content/kvkeys/nested/${hid}`, { title: "prototype keys", kvkv: updatedKvkv, lkv: updatedLkv, lrefs: updatedLrefs });
        expect({ status: updated.statusCode, body: updated.statusCode === 200 ? "" : updated.body.slice(0, 300) }).toEqual({ status: 200, body: "" });
        const restored = await raw("kvkeys__nested", "prototype keys");
        expect([keysOf(restored?.kvkv), keysOf(entryOf(restored?.kvkv, "toString")), keysOf(entryOf(restored?.kvkv, "valueOf"))]).toEqual([["en", "toString", "valueOf"], ["constructor", "hasOwnProperty"], ["constructor"]]);
        const reread = await get(`/api/content/kvkeys/nested/${hid}`);
        expect({ status: reread.status, text: reread.text }).toEqual({ status: 200, text: "" });
        expect([reread.body.kvkv, reread.body.lkv, reread.body.lrefs]).toEqual([mergedKvkv, updatedLkv, updatedLrefs]);

        const list = await get("/api/content/kvkeys/nested");
        expect({ status: list.status, text: list.text }).toEqual({ status: 200, text: "" });
        const row = (list.body.data as Array<IValues>).find((entry) => hidOf(entry._hid) === hid);
        expect([row?.kvkv, row?.lkv, row?.lrefs]).toEqual([mergedKvkv, updatedLkv, updatedLrefs]);

        // The references are populated by level under these keys. "constructor" is left out here:
        // populate places a record with lodash's `set`, which skips that key, so it keeps its hid.
        const byLevel = await get(`/api/content/kvkeys/nested/${hid}?populateLevel=1`);
        const populatedKinds = (byLevel.body.lrefs as Array<IValues>).map((entry) => Object.fromEntries(Object.entries(entryKinds(entry)).filter(([key]) => key !== "constructor")));
        const expectedKinds: Array<Record<string, string>> = [{ toString: "object" }, { hasOwnProperty: "object", toString: "object", valueOf: "object" }];
        expect(populatedKinds).toEqual(expectedKinds);
    });

    it("labels a record through a keyValue entry its template names by key, and populates the paths the web derives from it", async () => {
        const posted = await create("labelled", {
            title: "root", refs: { k7: leafHid, de: otherLeafHid }, dmap: { de: { ref: leafHid, note: "n" }, en: { ref: otherLeafHid, note: "m" } },
        });
        const hid = hidOf(posted._hid);

        const single = await get(`/api/content/kvkeys/labelled/${hid}`);
        expect(single.body._label).toBe("LEAF");
        const list = await get("/api/content/kvkeys/labelled");
        expect((list.body.data as Array<IValues>).map((row) => row._label)).toEqual(["LEAF"]);

        // The web asks dmap, dmap.de and dmap.de.ref: the de entry's reference is populated, the en entry's is not.
        const paths = templatePaths("{{context(referencedContent:/dmap.de.ref.title)}}");
        expect(paths).toEqual(["dmap", "dmap.de", "dmap.de.ref"]);
        const web = await get(`/api/content/kvkeys/labelled/${hid}?${paths.map((path) => `populate=${encodeURIComponent(path)}`).join("&")}`);
        const dmap = web.body.dmap as Record<string, IValues>;
        expect([typeof dmap.de.ref, typeof dmap.en.ref]).toEqual(["object", "string"]);
        expect((dmap.de.ref as IValues).title).toBe("LEAF");

        // The keyValue's name names every entry, the key one entry.
        const everyEntry = await get(`/api/content/kvkeys/labelled/${hid}?populate=dmap.ref&populate=refs`);
        const everyDmap = everyEntry.body.dmap as Record<string, IValues>;
        expect([typeof everyDmap.de.ref, typeof everyDmap.en.ref]).toEqual(["object", "object"]);
        expect(entryKinds(everyEntry.body.refs)).toEqual({ de: "object", k7: "object" });
        const oneEntry = await get(`/api/content/kvkeys/labelled/${hid}?populate=refs.k7`);
        expect(entryKinds(oneEntry.body.refs)).toEqual({ de: "string", k7: "object" });
    });
});
