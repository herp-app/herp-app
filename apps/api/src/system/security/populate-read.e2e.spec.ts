import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IAccount, IApiKeyPair, RolePermission } from "../../../test/restHarness.js";
import TestSetup from "../../../test/TestSetup.js";
import {
    buildRestApp,
    createAccount,
    hidOf,
    installViaRest,
    signedInject,
    storedList,
    useSameRealmStructuredClone,
} from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import ContentService from "../content/ContentService.js";
import { IMAGE_ASSET_TYPE } from "../assetTypes/AssetTypeSystemConfigurations.js";

/**
 * @file A populated reference is a read of the record it names, on the content API (ContentResolver
 * with SchemaUtils populate and the PermissionChecker read mask). A role that reads a record but not
 * the records it names never gets their values by `populate` or `populateLevel`, on a single read or
 * a list: a hid held by a field that is no reference (a string, a document's or a block's text, a
 * list or keyValue of strings) is never followed at all, and a populated reference
 * is judged wherever it sits (a list's document, a keyValue, a backwards reference, an asset slot).
 * An unreadable reference in a list or a keyValue keeps its hid in place, so a populated read
 * saved back keeps every row's reference. A role that may read the named records still gets them
 * populated. Record filters (a filtered allow or disallow, a filtered field rule) judge a populated
 * record as it is stored, its own references as hids, however deep the populate went. A record's
 * label (`_label`) is resolved from what the reader may read of the records its template walks,
 * and a populated record whose reader hides one of its fields loses its own `_label`. An
 * unreadable reference or asset a block chose keeps its hid, so a populated read saved back keeps
 * the block. The populated tenant stays whole for every reader, the records it names are judged;
 * its author is populated wherever the populate reaches it, also where another field named it first.
 * A record a write (create, update, bulk preview) carries populated is stored as its hid, exactly
 * as the hid itself would be (also one the writer may not read), and never stands in for the
 * stored one for other readers; a populated record of another type than its field declares is
 * judged as what it is. The sibling populate-staging.e2e covers what else a request carries.
 * A populate path names every entry of a keyValue by the keyValue's name (`kvRefs`); keyValueKeys.e2e
 * covers one entry named by its key.
 */

const BUNDLE = "Bundle.6ae9cd427839bae13ffb0580";
const SECRET_ENTITY = "Entity.6ae9cd421737063fe65d5790";
const HOLDER_ENTITY = "Entity.6ae9cd438818543f6bf42fbb";
const SHAPED_ENTITY = "Entity.6ae9cd432100ebca873e8161";
const CAT_ENTITY = "Entity.6ae9dff5f27e34e320c4217d";
const LABELLED_ENTITY = "Entity.6ae9dff98a06c847e1a09c91";
const MID_ENTITY = "Entity.6ae9e8584b768653b0aaa53f";
const TENANT_LABELLED_ENTITY = "Entity.6ae9e85991864f9cf2d8def4";
const LABEL_LABELLED_ENTITY = "Entity.6ae9e859277573bce9d3dec6";
const F = {
    title: "Field__string.6ae9cd43ddfa59de15860592",
    secretHolder: "Field__reference.6ae9cd438902834d1834669e",
    text: "Field__string.6ae9cd44c46035cd7c350658",
    doc: "Field__document.6ae9cd4448b26d1c6eb2bc3c",
    blk: "Field__block.6ae9cd4437b7f8c4da931cf2",
    strings: "Field__multiple.6ae9cd448b70754d363240d4",
    kv: "Field__keyValue.6ae9cd45cdf9ae4aac877aad",
    ref: "Field__reference.6ae9cd456debb35be00d15d2",
    rowsItem: "Field__document.6ae9cd45dd39ab25e4cd2b13",
    rows: "Field__multiple.6ae9cdf9cbcd7396b86988a7",
    backItem: "Field__referenceBackwards.6ae9cdf915f9f7a67e2b031a",
    back: "Field__multiple.6ae9cdf9e14adde2470c1801",
    linked: "Field__multiple.6ae9cdf9c893cac03d94ac89",
    kvRefs: "Field__keyValue.6ae9cdfaf710a5955edb3c45",
    file: "Field__asset.6ae9cdfa12b2df789fed1f89",
    shapeType: "Field__string.6ae9cdfa4fa9c238828ccaf3",
    shapeItems: "Field__string.6ae9cdfa685c3e5c2f34eb9c",
    category: "Field__reference.6ae9dff485eb29eaebbc8954",
    mid: "Field__reference.6ae9e858f446296e6d29093b",
    related: "Field__reference.6ae9e859e4c9e21656e1db7e",
    blkRef: "Field__block.6ae9e859f5c6dbb418942006",
    blkFile: "Field__block.6ae9e8593b6e82a8965c34f8",
};
/** The system fields every content entity carries (audit and soft delete). */
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};
const SECRET_TEXT = "TOP-SECRET-VALUE";
/** The title of a secret a record filter keeps from the filtered roles. */
const FILTERED_TEXT = "FILTERED-SECRET-VALUE";
/** The title of a secret the filtered roles may read. */
const VISIBLE_TEXT = "VISIBLE-SECRET-VALUE";
/** The administrator's email: the tenant's author, a user the limited role may not read. */
const ADMIN_EMAIL = "admin@example.test";
/** The title a write payload forges for a mid it carries populated. */
const FORGED_TEXT = "FORGED-MID-TITLE";

const field = (hid: string, name: string, fieldType: string, extra: Record<string, unknown> = {}): IValues =>
    ({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });

const CONFIGURATIONS: Array<IValues> = [
    { _hid: BUNDLE, type: "bundle", name: "populate", label: "Populate" },
    field(F.title, "title", "string"),
    field(F.secretHolder, "secretHolder", "reference", { reference: { type: "Content__populate__holder" } }),
    field(F.text, "text", "string"),
    field(F.doc, "doc", "document", { fields: { inner: F.text } }),
    field(F.blk, "blk", "block", { fields: { inner: F.text } }),
    field(F.strings, "strings", "multiple", { items: F.text }),
    field(F.kv, "kv", "keyValue", { items: F.text }),
    field(F.ref, "ref", "reference", { reference: { type: "Content__populate__secret" } }),
    field(F.rowsItem, "row", "document", { fields: { ref: F.ref, note: F.text } }),
    field(F.rows, "rows", "multiple", { items: F.rowsItem }),
    field(F.backItem, "backItem", "referenceBackwards", { reference: { type: "Content__populate__secret", field: F.secretHolder, fieldKey: "holder" } }),
    field(F.back, "back", "multiple", { items: F.backItem }),
    field(F.linked, "linked", "multiple", { items: F.ref }),
    field(F.kvRefs, "kvRefs", "keyValue", { items: F.ref }),
    field(F.file, "file", "asset", { assetType: IMAGE_ASSET_TYPE }),
    field(F.shapeType, "fieldType", "string"),
    field(F.shapeItems, "items", "string"),
    field(F.category, "category", "reference", { reference: { type: "Content__populate__cat" } }),
    field(F.mid, "mid", "reference", { reference: { type: "Content__populate__mid" } }),
    field(F.related, "related", "reference", { reference: { type: "Content__populate__mid" } }),
    field(F.blkRef, "blkRef", "block", { fields: { ref: F.ref, note: F.text } }),
    field(F.blkFile, "blkFile", "block", { fields: { file: F.file, note: F.text } }),
    { _hid: MID_ENTITY, type: "entity", bundle: BUNDLE, name: "mid", label: "Mid", fields: { ...SYSTEM_FIELDS, title: F.title, related: F.related } },
    { _hid: CAT_ENTITY, type: "entity", bundle: BUNDLE, name: "cat", label: "Category", fields: { ...SYSTEM_FIELDS, title: F.title } },
    { _hid: SECRET_ENTITY, type: "entity", bundle: BUNDLE, name: "secret", label: "Secret", fields: { ...SYSTEM_FIELDS, title: F.title, holder: F.secretHolder, category: F.category } },
    {
        _hid: HOLDER_ENTITY, type: "entity", bundle: BUNDLE, name: "holder", label: "Holder", fields: {
            ...SYSTEM_FIELDS, text: F.text, doc: F.doc, blk: F.blk, strings: F.strings, kv: F.kv,
            ref: F.ref, rows: F.rows, back: F.back, linked: F.linked, kvRefs: F.kvRefs, file: F.file, mid: F.mid,
            blkRef: F.blkRef, blkFile: F.blkFile,
        },
    },
    { _hid: SHAPED_ENTITY, type: "entity", bundle: BUNDLE, name: "shaped", label: "Shaped", fields: { ...SYSTEM_FIELDS, fieldType: F.shapeType, items: F.shapeItems } },
    {
        _hid: LABELLED_ENTITY, type: "entity", bundle: BUNDLE, name: "labelled", label: "Labelled",
        defaultReferenceLabel: "{{context(referencedContent:/ref.title)}}",
        fields: { ...SYSTEM_FIELDS, title: F.title, ref: F.ref },
    },
    {
        _hid: LABEL_LABELLED_ENTITY, type: "entity", bundle: BUNDLE, name: "labelledLabel", label: "Labelled by a label",
        defaultReferenceLabel: "L5[{{context(referencedContent:/ref._label)}}]",
        fields: { ...SYSTEM_FIELDS, title: F.title, ref: F.ref },
    },
    {
        _hid: TENANT_LABELLED_ENTITY, type: "entity", bundle: BUNDLE, name: "tenantLabelled", label: "Tenant labelled",
        defaultReferenceLabel: "T[{{context(referencedContent:/tenant.createdBy.email)}}]",
        fields: { ...SYSTEM_FIELDS, title: F.title },
    },
];

const read = (schema: string): RolePermission => ({ label: schema, type: "allow", schema, actions: ["read"] });

/** Every record with the given hid anywhere in a response body, populated (an object) or not. */
function recordsIn(value: unknown, hid: string): Array<IValues> {
    if (Array.isArray(value)) {
        return value.flatMap((item) => recordsIn(item, hid));
    }
    if (value === null || typeof value !== "object") {
        return [];
    }
    const record = value as IValues;
    const nested = Object.values(record).flatMap((child) => recordsIn(child, hid));
    return record._hid === hid ? [record, ...nested] : nested;
}

/** Paths of fields that hold the secret's hid but are no reference. */
const NO_REFERENCE_PATHS = ["text", "doc.inner", "blk.inner", "strings", "kv", "rows.note"];
/** Paths of references to records the limited role may not read. */
const REFERENCE_PATHS = ["ref", "rows.ref", "linked", "kvRefs", "back", "file"];

describe("Populate on the content API: a populated reference is a read", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    /** Reads holders, shaped and labelled records, nothing they name. */
    let limited: IAccount;
    /** Reads holders, labelled records, secrets and assets. */
    let reader: IAccount;
    /** Reads and updates holders, reads nothing they name. */
    let editor: IAccount;
    let admin: IAccount;
    let secretHid: string;
    let backHid: string;
    let assetHid: string;
    let holderHid: string;
    let shapedHid: string;

    for (const configuration of CONFIGURATIONS) {
        test.addConfiguration(configuration);
    }

    useSameRealmStructuredClone();

    async function roleWith(title: string, permissions: Array<RolePermission>): Promise<string> {
        const created = await signedInject(app, admin.key, "POST", "/api/content/system/roles", { title, type: "custom", permissions });
        expect(created.statusCode).toBe(200);
        return hidOf(created.json<IValues>()._hid);
    }

    async function create(entity: string, payload: Record<string, unknown>): Promise<string> {
        const created = await signedInject(app, admin.key, "POST", `/api/content/populate/${entity}`, payload);
        expect({ entity, status: created.statusCode, body: created.statusCode === 200 ? "" : created.body }).toEqual({ entity, status: 200, body: "" });
        return hidOf(created.json<IValues>()._hid);
    }

    /** A holder (the main one unless named) as a single read and as a list row, both with the given query. */
    async function holderAs(key: IApiKeyPair, query: string, hid: string = holderHid): Promise<{ single: IValues; listed: IValues; bodies: string }> {
        const single = await signedInject(app, key, "GET", `/api/content/populate/holder/${hid}?${query}`);
        const list = await signedInject(app, key, "GET", `/api/content/populate/holder?${query}`);
        expect(single.statusCode).toBe(200);
        expect(list.statusCode).toBe(200);
        const listed = list.json<{ data: Array<IValues> }>().data.find((row) => hidOf(row._hid) === hid);
        expect(listed).toBeDefined();
        return { single: single.json<IValues>(), listed: listed as IValues, bodies: single.body + list.body };
    }

    /** The label of a labelled record (of the given entity) as a single read and as a list row, both with the given query. */
    async function labelsOf(key: IApiKeyPair, hid: string, query: string, entity: string = "labelled"): Promise<Array<unknown>> {
        const search = query ? `?${query}` : "";
        const single = await signedInject(app, key, "GET", `/api/content/populate/${entity}/${hid}${search}`);
        const list = await signedInject(app, key, "GET", `/api/content/populate/${entity}${search}`);
        expect(single.statusCode).toBe(200);
        expect(list.statusCode).toBe(200);
        return [single.json<IValues>()._label, list.json<{ data: Array<IValues> }>().data.find((row) => row._hid === hid)?._label];
    }

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        app = await buildRestApp();

        ({ admin } = await installViaRest(app));
        limited = await createAccount("limited", [await roleWith("holdersOnly", [
            read("Content__populate__holder"), read("Content__populate__shaped"), read("Content__populate__labelled"),
            read("Content__populate__tenantLabelled"),
        ])], admin.hid);
        reader = await createAccount("reader", [await roleWith("holdersAndSecrets", [
            read("Content__populate__holder"),
            read("Content__populate__labelled"),
            read("Content__populate__labelledLabel"),
            read("Content__populate__secret"),
            read("Content__system__assets"),
        ])], admin.hid);
        editor = await createAccount("editor", [await roleWith("holderEditor", [
            { label: "holders", type: "allow", schema: "Content__populate__holder", actions: ["read", "update"] },
        ])], admin.hid);

        secretHid = await create("secret", { title: SECRET_TEXT });
        const assetSchema = ContentService.getInstance().getContentSchemaByName("system", "assets");
        const now = new Date();
        const asset = await ContentService.getInstance().create(assetSchema.build({
            assetType: IMAGE_ASSET_TYPE,
            filename: `${SECRET_TEXT}.png`,
            blob: { key: "populate-read", size: 1, mimeType: "image/png", checksum: "populate-read" },
            createdBy: admin.hid, updatedBy: admin.hid, createdAt: now, updatedAt: now,
            tenant: hidOf((await storedList("tenants"))[0]._hid),
        }));
        assetHid = String(asset._hid);
        holderHid = await create("holder", {
            text: secretHid,
            doc: { inner: secretHid },
            blk: { inner: secretHid },
            strings: [secretHid, "plain"],
            kv: { a: secretHid },
            ref: secretHid,
            rows: [{ ref: secretHid, note: secretHid }],
            linked: [secretHid],
            kvRefs: { a: secretHid },
            file: assetHid,
        });
        backHid = await create("secret", { title: SECRET_TEXT, holder: holderHid });
        shapedHid = await create("shaped", { fieldType: "multiple", items: secretHid });
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("lets the limited role read the holder but neither the secret nor the asset directly", async () => {
        expect((await signedInject(app, limited.key, "GET", `/api/content/populate/holder/${holderHid}`)).statusCode).toBe(200);
        expect((await signedInject(app, limited.key, "GET", `/api/content/populate/secret/${secretHid}`)).statusCode).toBe(403);
        expect((await signedInject(app, limited.key, "GET", `/api/content/system/assets/${assetHid}`)).statusCode).toBe(403);
    });

    it("never follows a hid held by a field that is no reference, for nobody", async () => {
        for (const key of [admin.key, limited.key]) {
            for (const path of NO_REFERENCE_PATHS) {
                const { single, listed } = await holderAs(key, `populate=${path}`);
                for (const holder of [single, listed]) {
                    expect(holder.text).toBe(secretHid);
                    expect(holder.doc).toEqual({ inner: secretHid });
                    expect(holder.blk).toEqual(expect.objectContaining({ inner: secretHid }));
                    expect(holder.strings).toEqual([secretHid, "plain"]);
                    expect(holder.kv).toEqual({ a: secretHid });
                    expect(holder.rows).toEqual([expect.objectContaining({ note: secretHid })]);
                }
            }
        }
    });

    it("hands the limited role no populated record it may not read, by path or by level", async () => {
        const queries = [...[...NO_REFERENCE_PATHS, ...REFERENCE_PATHS].map((path) => `populate=${path}`), "populateLevel=1", "populateLevel=2"];
        const leaking: Array<string> = [];
        for (const query of queries) {
            const { bodies } = await holderAs(limited.key, query);
            if (bodies.includes(SECRET_TEXT)) {
                leaking.push(query);
            }
        }
        expect(leaking).toEqual([]);

        const { single, listed } = await holderAs(limited.key, REFERENCE_PATHS.map((path) => `populate=${path}`).join("&"));
        for (const holder of [single, listed]) {
            // A single reference goes, a reference in a list or a keyValue keeps its hid.
            expect(holder.ref).toBeUndefined();
            expect(holder.file).toBeUndefined();
            expect((holder.rows as Array<IValues>)[0].ref).toBe(secretHid);
            expect(holder.linked).toEqual([secretHid]);
            expect(holder.kvRefs).toEqual({ a: secretHid });
            expect(holder.back).toEqual([backHid]);
        }
    });

    it("keeps every row's reference when a populated read is saved back without its first row", async () => {
        const secondHid = await create("secret", { title: SECRET_TEXT });
        const rowsHolder = await create("holder", { rows: [{ ref: secretHid, note: "first" }, { ref: secondHid, note: "second" }] });

        const read = await signedInject(app, editor.key, "GET", `/api/content/populate/holder/${rowsHolder}?populate=rows.ref`);
        expect(read.statusCode).toBe(200);
        const rows = read.json<IValues>().rows as Array<IValues>;

        // The editor removes the first row and saves what it read of the rest.
        const written = await signedInject(app, editor.key, "PUT", `/api/content/populate/holder/${rowsHolder}`, { rows: rows.slice(1) });
        expect(written.statusCode).toBe(200);
        const stored = await signedInject(app, admin.key, "GET", `/api/content/populate/holder/${rowsHolder}`);
        expect(stored.json<IValues>().rows).toEqual([{ ref: secondHid, note: "second" }]);
        expect(rows).toEqual([{ ref: secretHid, note: "first" }, { ref: secondHid, note: "second" }]);
    });

    it("keeps a populated reference a row of a write carries as its hid", async () => {
        const secondHid = await create("secret", { title: SECRET_TEXT });
        const rowsHolder = await create("holder", { rows: [{ ref: secretHid, note: "first" }, { ref: secondHid, note: "second" }] });

        const written = await signedInject(app, editor.key, "PUT", `/api/content/populate/holder/${rowsHolder}`, {
            rows: [{ ref: { _hid: secondHid, title: "written" }, note: "second" }],
        });
        expect(written.statusCode).toBe(200);
        const stored = await signedInject(app, admin.key, "GET", `/api/content/populate/holder/${rowsHolder}`);
        expect(stored.json<IValues>().rows).toEqual([{ ref: secondHid, note: "second" }]);
    });

    it("writes a populated single reference as its hid, as it writes the hid itself, also one the writer may not read", async () => {
        const secondHid = await create("secret", { title: SECRET_TEXT });
        for (const [label, ref] of [["hid", secondHid], ["populated", { _hid: secondHid, title: "written" }]] as const) {
            const target = await create("holder", { ref: secretHid });
            const written = await signedInject(app, editor.key, "PUT", `/api/content/populate/holder/${target}`, { ref });
            expect({ label, status: written.statusCode }).toEqual({ label, status: 200 });
            const stored = await signedInject(app, admin.key, "GET", `/api/content/populate/holder/${target}`);
            expect({ label, ref: stored.json<IValues>().ref }).toEqual({ label, ref: secondHid });
        }
    });

    /** The query that populates both block choices. */
    const BLOCK_CHOICES = "populate=blkRef.ref&populate=blkFile.file";
    /** A holder's blocks naming the secret and the asset as their choices, as hids. */
    const CHOSEN = (): IValues => ({ blkRef: expect.objectContaining({ ref: secretHid }), blkFile: expect.objectContaining({ file: assetHid }) });

    it("keeps an unreadable reference or asset a block chose as its hid", async () => {
        const blocks = await create("holder", { text: "before", blkRef: { ref: secretHid }, blkFile: { file: assetHid } });
        const chosen = CHOSEN();

        for (const [who, key] of [["limited", limited.key], ["editor", editor.key]] as const) {
            for (const search of [BLOCK_CHOICES, "populateLevel=1"]) {
                const { single, listed } = await holderAs(key, search, blocks);
                for (const holder of [single, listed]) {
                    expect({ who, search, blkRef: holder.blkRef, blkFile: holder.blkFile }).toEqual({ who, search, ...chosen });
                }
            }
        }
        const { single: asReader } = await holderAs(reader.key, BLOCK_CHOICES, blocks);
        expect({ blkRef: asReader.blkRef, blkFile: asReader.blkFile }).toEqual({
            blkRef: expect.objectContaining({ ref: expect.objectContaining({ _hid: secretHid, title: SECRET_TEXT }) }),
            blkFile: expect.objectContaining({ file: expect.objectContaining({ _hid: assetHid }) }),
        });
    });

    it("keeps both block choices when an editor saves a populated read back", async () => {
        const blocks = await create("holder", { text: "before", blkRef: { ref: secretHid }, blkFile: { file: assetHid } });

        // The editor saves back what it read, with one field changed.
        const response = await signedInject(app, editor.key, "GET", `/api/content/populate/holder/${blocks}?${BLOCK_CHOICES}`);
        expect(response.statusCode).toBe(200);
        const values = response.json<IValues>();
        delete values._can;
        delete values._label;
        const written = await signedInject(app, editor.key, "PUT", `/api/content/populate/holder/${blocks}`, { ...values, text: "after" });
        expect(written.statusCode).toBe(200);
        const stored = (await signedInject(app, admin.key, "GET", `/api/content/populate/holder/${blocks}`)).json<IValues>();
        expect({ text: stored.text, blkRef: stored.blkRef, blkFile: stored.blkFile }).toEqual({ text: "after", ...CHOSEN() });
    });

    it("populates them for a role that may read them", async () => {
        const { single, listed } = await holderAs(reader.key, REFERENCE_PATHS.map((path) => `populate=${path}`).join("&"));
        const secret = expect.objectContaining({ _hid: secretHid, title: SECRET_TEXT });
        for (const holder of [single, listed]) {
            expect(holder.ref).toEqual(secret);
            expect((holder.rows as Array<IValues>)[0].ref).toEqual(secret);
            expect(holder.linked).toEqual([secret]);
            expect(holder.kvRefs).toEqual({ a: secret });
            expect(holder.back).toEqual([expect.objectContaining({ _hid: backHid, title: SECRET_TEXT })]);
            expect(holder.file).toEqual(expect.objectContaining({ _hid: assetHid, filename: `${SECRET_TEXT}.png` }));
        }
    });

    it("labels a record only with what the reader may read of the records its label template walks", async () => {
        const labelledHid = await create("labelled", { title: "Labelled", ref: secretHid });
        for (const query of ["", "populate=ref"]) {
            // The template walks a secret the limited role may not read: the label falls back to the title.
            expect({ query, labels: await labelsOf(limited.key, labelledHid, query) }).toEqual({ query, labels: ["Labelled", "Labelled"] });
            expect({ query, labels: await labelsOf(reader.key, labelledHid, query) }).toEqual({ query, labels: [SECRET_TEXT, SECRET_TEXT] });
        }
    });

    it("drops the label of a populated record whose reader hides one of its fields", async () => {
        const fieldTitle = await createAccount("fieldTitle", [await roleWith("secretsWithoutTitle", [
            read("Content__populate__holder"), read("Content__populate__labelledLabel"), read("Content__populate__secret"),
            { label: "no secret titles", type: "disallow", schema: "Content__populate__secret", actions: ["read"], fields: ["title"] },
        ])], admin.hid);

        // The secret's label is its title: no query may hand it out.
        const leaking: Array<string> = [];
        for (const query of [...REFERENCE_PATHS.map((path) => `populate=${path}`), "populateLevel=1", "populateLevel=2"]) {
            const { bodies } = await holderAs(fieldTitle.key, query);
            if (bodies.includes(SECRET_TEXT)) {
                leaking.push(query);
            }
        }
        expect(leaking).toEqual([]);

        // The secret stays populated, without its title and its label, wherever it sits.
        const { single, listed } = await holderAs(fieldTitle.key, "populate=ref&populate=rows.ref&populate=linked&populate=kvRefs");
        for (const holder of [single, listed]) {
            const secrets = recordsIn(holder, secretHid);
            expect(secrets.map((record) => ({ title: record.title, label: record._label }))).toEqual([1, 2, 3, 4].map(() => ({ title: undefined, label: undefined })));
        }
        // A reader the rule does not hit keeps it.
        expect(((await holderAs(reader.key, "populate=ref")).single.ref as IValues)._label).toBe(SECRET_TEXT);

        // A label template naming the populated record's label.
        const labelledHid = await create("labelledLabel", { title: "Labelled", ref: secretHid });
        expect((await labelsOf(fieldTitle.key, labelledHid, "", "labelledLabel")).filter((label) => String(label).includes(SECRET_TEXT))).toEqual([]);
        expect(await labelsOf(reader.key, labelledHid, "", "labelledLabel")).toEqual([`L5[${SECRET_TEXT}]`, `L5[${SECRET_TEXT}]`]);
    });

    it("keeps the populated tenant for every reader and judges the records it names like any other", async () => {
        const tenantHid = hidOf((await storedList("tenants"))[0]._hid);
        // A role that denies reading tenants outright still gets the tenant of its records whole.
        const tenantDenied = await createAccount("tenantDenied", [await roleWith("holdersWithoutTenants", [
            read("Content__populate__holder"),
            { label: "no tenants", type: "disallow", schema: "Content__system__tenants", actions: ["read"] },
        ])], admin.hid);
        // The tenant's author is populated wherever the populate reaches it, like any record named at
        // several places (the holder's own audit fields name the same user), and goes for a reader
        // who may not read users. Only an author the populate does not ask for stays a bare hid: an
        // address, never the record.
        const authors: Record<string, { createdBy: string; updatedBy: string }> = {
            "populateLevel=2": { createdBy: "undefined", updatedBy: "undefined" },
            "populateLevel=3": { createdBy: "undefined", updatedBy: "undefined" },
            "populate=tenant&populate=tenant.createdBy": { createdBy: "undefined", updatedBy: "string" },
            "populate=tenant&populate=tenant.updatedBy": { createdBy: "string", updatedBy: "undefined" },
        };
        for (const [who, key] of [["limited", limited.key], ["tenantDenied", tenantDenied.key]] as const) {
            for (const [query, author] of Object.entries(authors)) {
                const { single, listed, bodies } = await holderAs(key, query);
                expect({ who, query, leaks: bodies.includes(ADMIN_EMAIL) }).toEqual({ who, query, leaks: false });
                for (const holder of [single, listed]) {
                    const tenant = holder.tenant as IValues;
                    expect({ who, query, tenant: hidOf(tenant?._hid), title: typeof tenant?.title, createdBy: typeof tenant?.createdBy, updatedBy: typeof tenant?.updatedBy })
                        .toEqual({ who, query, tenant: tenantHid, title: "string", ...author });
                }
            }
        }

        // A reader of users still gets the tenant's author populated, by path and at every level.
        for (const query of ["populate=tenant&populate=tenant.createdBy", "populateLevel=2", "populateLevel=3"]) {
            const { single, listed } = await holderAs(admin.key, query);
            for (const holder of [single, listed]) {
                expect({ query, createdBy: (holder.tenant as IValues).createdBy }).toEqual({ query, createdBy: expect.objectContaining({ email: ADMIN_EMAIL }) });
            }
        }

        // A label template walking the tenant's author resolves only what the reader may read.
        const labelledHid = await create("tenantLabelled", { title: "Tenant labelled" });
        expect(await labelsOf(limited.key, labelledHid, "", "tenantLabelled")).toEqual(["T[]", "T[]"]);
        expect(await labelsOf(admin.key, labelledHid, "", "tenantLabelled")).toEqual([`T[${ADMIN_EMAIL}]`, `T[${ADMIN_EMAIL}]`]);
    });

    it("does not walk a record's fields called fieldType and items as a field's shape", async () => {
        for (const key of [admin.key, limited.key]) {
            const single = await signedInject(app, key, "GET", `/api/content/populate/shaped/${shapedHid}?populateLevel=2`);
            const list = await signedInject(app, key, "GET", "/api/content/populate/shaped?populateLevel=2");
            expect(single.statusCode).toBe(200);
            expect(list.statusCode).toBe(200);
            expect(single.json<IValues>().items).toBe(secretHid);
            expect(list.json<{ data: Array<IValues> }>().data.map((row) => row.items)).toEqual([secretHid]);
        }
    });

    describe("record filters on a reference field judge a populated record as stored", () => {
        /** The secrets of the hidden category are the ones the filters keep out. */
        let hiddenSecret: string;
        let visibleSecret: string;
        let filterHolder: string;
        /** Reads holders, categories and secrets, but not the secrets of the hidden category. */
        let denied: IAccount;
        /** Reads holders, categories and only the secrets of the visible category. */
        let allowed: IAccount;
        /** Reads holders, categories and secrets, but not the title of a secret of the hidden category. */
        let titleDenied: IAccount;

        /** Populates that also populate the secret's own category: by level, and by nested paths. */
        const QUERIES = [
            "populateLevel=2",
            "populateLevel=3",
            "populate=ref&populate=ref.category",
            "populate=linked&populate=linked.category",
            "populate=rows.ref&populate=rows.ref.category",
        ];

        beforeAll(async () => {
            const hiddenCat = await create("cat", { title: "hidden" });
            const visibleCat = await create("cat", { title: "visible" });
            hiddenSecret = await create("secret", { title: FILTERED_TEXT, category: hiddenCat });
            visibleSecret = await create("secret", { title: VISIBLE_TEXT, category: visibleCat });
            filterHolder = await create("holder", {
                ref: hiddenSecret,
                rows: [{ ref: hiddenSecret, note: "row" }],
                linked: [hiddenSecret, visibleSecret],
                kvRefs: { h: hiddenSecret },
            });
            const inHidden = JSON.stringify({ category: { $eq: hiddenCat } });
            denied = await createAccount("denied", [await roleWith("hiddenCategoryDenied", [
                read("Content__populate__holder"), read("Content__populate__labelled"), read("Content__populate__cat"), read("Content__populate__secret"),
                { label: "not the hidden category", type: "disallow", schema: "Content__populate__secret", actions: ["read"], filter: inHidden },
            ])], admin.hid);
            allowed = await createAccount("allowed", [await roleWith("visibleCategoryAllowed", [
                read("Content__populate__holder"), read("Content__populate__cat"),
                { label: "the visible category", type: "allow", schema: "Content__populate__secret", actions: ["read"], filter: JSON.stringify({ category: { $eq: visibleCat } }) },
            ])], admin.hid);
            titleDenied = await createAccount("titleDenied", [await roleWith("hiddenCategoryTitleDenied", [
                read("Content__populate__holder"), read("Content__populate__labelled"), read("Content__populate__cat"), read("Content__populate__secret"),
                { label: "no title in the hidden category", type: "disallow", schema: "Content__populate__secret", actions: ["read"], fields: ["title"], filter: inHidden },
            ])], admin.hid);
        });

        it("keeps a record a filtered disallow denies out of every populate", async () => {
            expect((await signedInject(app, denied.key, "GET", `/api/content/populate/secret/${hiddenSecret}`)).statusCode).toBe(403);
            expect((await signedInject(app, denied.key, "GET", `/api/content/populate/secret/${visibleSecret}`)).statusCode).toBe(200);

            const leaking: Array<string> = [];
            for (const query of QUERIES) {
                const { bodies } = await holderAs(denied.key, query, filterHolder);
                if (bodies.includes(FILTERED_TEXT)) {
                    leaking.push(query);
                }
            }
            expect(leaking).toEqual([]);

            const { single, listed } = await holderAs(denied.key, "populateLevel=2", filterHolder);
            for (const holder of [single, listed]) {
                expect(holder.ref).toBeUndefined();
                expect(holder.rows).toEqual([{ ref: hiddenSecret, note: "row" }]);
                expect(holder.linked).toEqual([hiddenSecret, expect.objectContaining({ _hid: visibleSecret, title: VISIBLE_TEXT })]);
                expect(holder.kvRefs).toEqual({ h: hiddenSecret });
            }
        });

        it("keeps a record a filtered allow grants populated, and only that one", async () => {
            expect((await signedInject(app, allowed.key, "GET", `/api/content/populate/secret/${hiddenSecret}`)).statusCode).toBe(403);
            expect((await signedInject(app, allowed.key, "GET", `/api/content/populate/secret/${visibleSecret}`)).statusCode).toBe(200);

            for (const query of QUERIES) {
                const { single, listed, bodies } = await holderAs(allowed.key, query, filterHolder);
                expect({ query, leaks: bodies.includes(FILTERED_TEXT) }).toEqual({ query, leaks: false });
                if (query.startsWith("populateLevel") || query.startsWith("populate=linked")) {
                    for (const holder of [single, listed]) {
                        expect({ query, linked: holder.linked }).toEqual({
                            query, linked: [hiddenSecret, expect.objectContaining({ _hid: visibleSecret, title: VISIBLE_TEXT })],
                        });
                    }
                }
            }
        });

        it("hides the field a filtered field rule denies of a populated record", async () => {
            const plain = await signedInject(app, titleDenied.key, "GET", `/api/content/populate/secret/${hiddenSecret}`);
            expect(plain.statusCode).toBe(200);
            expect(plain.json<IValues>().title).toBeUndefined();

            // The secret with its own category populated, as a single read and as a list row.
            for (const query of ["populate=category", "populateLevel=1"]) {
                const single = await signedInject(app, titleDenied.key, "GET", `/api/content/populate/secret/${hiddenSecret}?${query}`);
                const list = await signedInject(app, titleDenied.key, "GET", `/api/content/populate/secret?${query}`);
                const rows = list.json<{ data: Array<IValues> }>().data;
                expect({ query, single: single.json<IValues>().title, listed: rows.find((row) => row._hid === hiddenSecret)?.title }).toEqual({ query, single: undefined, listed: undefined });
                expect(rows.find((row) => row._hid === visibleSecret)?.title).toBe(VISIBLE_TEXT);
            }

            // The secret populated in a holder, together with its category.
            for (const query of QUERIES) {
                const { single, listed } = await holderAs(titleDenied.key, query, filterHolder);
                for (const holder of [single, listed]) {
                    const hidden = recordsIn(holder, hiddenSecret);
                    expect({ query, populated: hidden.length > 0, titles: hidden.map((record) => record.title) }).toEqual({
                        query, populated: true, titles: hidden.map(() => undefined),
                    });
                }
            }
        });

        it("drops the label of a populated record a filtered field rule hides a field of, and only of that one", async () => {
            for (const query of QUERIES) {
                const { single, listed, bodies } = await holderAs(titleDenied.key, query, filterHolder);
                expect({ query, leaks: bodies.includes(FILTERED_TEXT) }).toEqual({ query, leaks: false });
                // The visible secret keeps the label the administrator sees (a sub-populated record
                // carries none for anyone).
                const asAdmin = await holderAs(admin.key, query, filterHolder);
                const labelsOfVisible = (holder: IValues): Array<unknown> => recordsIn(holder, visibleSecret).map((record) => record._label);
                expect({ query, single: labelsOfVisible(single), listed: labelsOfVisible(listed) })
                    .toEqual({ query, single: labelsOfVisible(asAdmin.single), listed: labelsOfVisible(asAdmin.listed) });
                if (query === "populateLevel=2") {
                    expect(labelsOfVisible(single)).toEqual([VISIBLE_TEXT]);
                }
            }
        });

        it("labels a record without what a filter keeps from the reader of the records its template walks", async () => {
            const labelledHid = await create("labelled", { title: "Labelled", ref: hiddenSecret });
            for (const [who, key] of [["denied", denied.key], ["titleDenied", titleDenied.key]] as const) {
                expect({ who, labels: await labelsOf(key, labelledHid, "") }).toEqual({ who, labels: ["Labelled", "Labelled"] });
            }
            const visibleHid = await create("labelled", { title: "Labelled", ref: visibleSecret });
            expect(await labelsOf(titleDenied.key, visibleHid, "")).toEqual([VISIBLE_TEXT, VISIBLE_TEXT]);
        });
    });

    describe("a populated record a write carries never stands in for the stored one", () => {
        /** Reads, creates, updates and bulk-edits holders, reads mids, nothing else. */
        let forger: IAccount;

        beforeAll(async () => {
            forger = await createAccount("forger", [await roleWith("holderForger", [
                { label: "holders", type: "allow", schema: "Content__populate__holder", actions: ["read", "create", "update", "bulkOperations"] },
                read("Content__populate__mid"),
            ])], admin.hid);
        });

        /** A mid as the forger reads it, without what a read adds. */
        async function midAsRead(mid: string): Promise<IValues> {
            const response = await signedInject(app, forger.key, "GET", `/api/content/populate/mid/${mid}`);
            expect(response.statusCode).toBe(200);
            const values = response.json<IValues>();
            delete values._can;
            delete values._label;
            return values;
        }

        /** The title of a mid as another reader gets it populated in another holder. */
        async function titleOfMidElsewhere(mid: string): Promise<unknown> {
            const elsewhere = await create("holder", { mid });
            const response = await signedInject(app, admin.key, "GET", `/api/content/populate/holder/${elsewhere}?populate=mid`);
            expect(response.statusCode).toBe(200);
            return (response.json<IValues>().mid as IValues | undefined)?.title;
        }

        it("hands no record of another type through a mid whose populated `related` a write forged", async () => {
            const mid = await create("mid", { title: "plain mid" });
            const holder = await create("holder", { mid });
            const other = await create("holder", { mid });
            expect((await signedInject(app, forger.key, "GET", `/api/content/populate/secret/${secretHid}`)).statusCode).toBe(403);

            // The forger saves its holder with the mid as it read it, its `related` naming a secret.
            const written = await signedInject(app, forger.key, "PUT", `/api/content/populate/holder/${holder}`, {
                mid: { ...(await midAsRead(mid)), related: { _hid: secretHid } },
            });
            expect(written.statusCode).toBe(200);
            expect((await signedInject(app, admin.key, "GET", `/api/content/populate/mid/${mid}`)).json<IValues>().related).toBeUndefined();

            const leaking: Array<string> = [];
            for (const query of ["populate=mid&populate=mid.related", "populateLevel=2"]) {
                for (const [name, hid] of [["holder", holder], ["other", other]] as const) {
                    const { single, listed, bodies } = await holderAs(forger.key, query, hid);
                    if (bodies.includes(SECRET_TEXT)) {
                        leaking.push(`${name} ${query}`);
                    }
                    for (const row of [single, listed]) {
                        expect({ name, query, related: (row.mid as IValues).related }).toEqual({ name, query, related: undefined });
                    }
                }
            }
            expect(leaking).toEqual([]);
        });

        it("stores a populated reference a create, an update or a bulk preview carries as its hid, and stages nothing of it", async () => {
            // An update.
            const updatedMid = await create("mid", { title: "plain mid" });
            const updated = await create("holder", {});
            const update = await signedInject(app, forger.key, "PUT", `/api/content/populate/holder/${updated}`, {
                mid: { ...(await midAsRead(updatedMid)), title: FORGED_TEXT },
            });
            expect(update.statusCode).toBe(200);
            expect((await signedInject(app, admin.key, "GET", `/api/content/populate/holder/${updated}`)).json<IValues>().mid).toBe(updatedMid);

            // A create.
            const createdMid = await create("mid", { title: "plain mid" });
            const creation = await signedInject(app, forger.key, "POST", "/api/content/populate/holder", {
                mid: { ...(await midAsRead(createdMid)), title: FORGED_TEXT },
            });
            expect(creation.statusCode).toBe(200);
            const createdHid = hidOf(creation.json<IValues>()._hid);
            expect((await signedInject(app, admin.key, "GET", `/api/content/populate/holder/${createdHid}`)).json<IValues>().mid).toBe(createdMid);

            // A bulk preview, which writes nothing.
            const previewedMid = await create("mid", { title: "plain mid" });
            const previewed = await create("holder", {});
            const preview = await signedInject(app, forger.key, "POST", "/api/content/populate/holder/bulk", {
                hids: [previewed], dryRun: true,
                operations: [{ field: "mid", operation: "set", value: { ...(await midAsRead(previewedMid)), title: FORGED_TEXT } }],
            });
            expect({ status: preview.statusCode, errors: preview.json<{ errors: Array<unknown> }>().errors }).toEqual({ status: 200, errors: [] });

            // Every other reader still gets each mid as it is stored.
            for (const mid of [updatedMid, createdMid, previewedMid]) {
                expect({ mid, title: await titleOfMidElsewhere(mid) }).toEqual({ mid, title: "plain mid" });
            }
        });
    });
});
