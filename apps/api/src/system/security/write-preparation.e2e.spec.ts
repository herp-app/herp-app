import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IAccount, RolePermission } from "../../../test/restHarness.js";
import type View from "../views/View.js";
import { jest } from "@jest/globals";
import crypto from "node:crypto";
import TestSetup from "../../../test/TestSetup.js";
import {
    buildRestApp,
    createAccount,
    hidOf,
    installViaRest,
    signedInject,
    useSameRealmStructuredClone,
} from "../../../test/restHarness.js";
import SocketService from "../../api/websocket/SocketService.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import ContentService from "../content/ContentService.js";
import { setSearchEngine } from "../search/SearchEngineFactory.js";
import { IMAGE_ASSET_TYPE } from "../assetTypes/AssetTypeSystemConfigurations.js";
import { ValidationMode } from "../schemas/ISchema.js";
import ViewService from "../views/ViewService.js";
import BulkOperationDocumentService from "../bulkOperations/BulkOperationDocument.js";
import CounterService from "../counters/CounterService.js";

/**
 * @file The preparation pass of a write (create, update, delete, kanban move, bulk preview) follows
 * only what the record stores: a serial's `{{context(record:…)}}` and a dynamic
 * document's schema source load the record a reference names at the hid the field stores (its declared
 * type with the given id), never through a value that is no reference. A reference of a type its field
 * does not take (referenceMultiple, asset, backwards) is refused before the pass.
 * A serial's record path reads as the writer reads it (a type, a record filter, a field their roles
 * hide is not read), also behind a delete and a kanban move. A dynamic document's
 * source and the schema it inherits are read with system context: the article
 * system must not lose data, so a writer who may not read the source or its parent keeps the stored
 * entries and can still save the record.
 * On a record that already exists (an update, a delete, a kanban move, a bulk run), a serial whose
 * record path reaches what the writer's read withholds (a record they may not read, a field their
 * roles hide) stays missing: the write goes through, no number is drawn and no fallback is stored,
 * so the next write by someone who reads it generates the full serial. A create
 * keeps its rule: the format's fallback, or the refusal naming the path. A bulk edit of a
 * dynamic document's values is refused, as the bulk form never offers them.
 */

// Content writes announce themselves on the websocket bus; no socket server runs here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const NAME = "prep";
const BUNDLE = "Bundle.6aea5f67f01cf1ca0221a82d";
const T = (entity: string): string => `Content__${NAME}__${entity}`;
const F = {
    title: "Field__string.6aea5f674ce95580b939cac4",
    code: "Field__string.6aea5f67a742eeb9a3a697c9",
    productType: "Field__reference.6aea5f67703df7cb6b878f12",
    sku: "Field__serial.6aea5f68b05bdac6f8742b7d",
    product: "Field__reference.6aea5f6898625761130fb763",
    vsku: "Field__serial.6aea5f68567924a86c3f588c",
    text: "Field__string.6aea5f69ab239d53e2859b0e",
    tsku: "Field__serial.6aea5f6959bca3c9fafbcd63",
    attributes: "Field__dynamicDocumentSchema.6aea5f6964f4541115e815c3",
    source: "Field__reference.6aea5f69427816413b1528a1",
    vals: "Field__dynamicDocumentValues.6aea5f69f921e11fdd013d22",
    file: "Field__asset.6aea5f6a967b172464a4bd0c",
    rm: "Field__referenceMultiple.6aea5f6a09f8104876c8bb41",
    holder: "Field__reference.6aea5f6ab774621a45ad33aa",
    backItem: "Field__referenceBackwards.6aea5f6a5b563af643f8eb13",
    back: "Field__multiple.6aea5f6b8ed9532f59a0edcd",
    own: "Field__dynamicDocumentSchema.6aea5f6da983168903f7a476",
    pattrs: "Field__dynamicDocumentSchema.6aeb298c4eeafb76c685c0e5",
    pvals: "Field__dynamicDocumentValues.6aeb298c19627d3202536295",
    lsku: "Field__serial.6aeb298c79dde8cb73941bb8",
    status: "Field__enumeration.6aeb298c013d35ce3894fdc7",
    weight: "Field__number.6aeb298da0257c288a368cac",
    client: "Field__reference.6aeb31c3ac1cf6618910b781",
    tno: "Field__serial.6aeb31c32c3bc4e17103c3d6",
    nno: "Field__serial.6aeb31c473f1837bd51b307c",
};
const LINE_ENTITY = "Entity.6aeb298d8559e992508bdc76";
const CLIENT_ENTITY = "Entity.6aeb31c489905d5fdbd6e892";
const TICKET_ENTITY = "Entity.6aeb31c43fcf8625ed88104f";
const NOTE_ENTITY = "Entity.6aeb31c41751e8539f57be92";
/** Kanban views (stubbed, see kanbanViews): column `status`, weight `weight`. */
const LINE_KANBAN = "View.6aeb298d63c4cfc2a71a9fe4";
const TICKET_KANBAN = "View.6aeb31c54dbc35ec573f0f1a";
const NOTE_KANBAN = "View.6aeb31c549eca03606f016c0";
const KANBAN_ENTITIES: Record<string, string> = { [LINE_KANBAN]: LINE_ENTITY, [TICKET_KANBAN]: TICKET_ENTITY, [NOTE_KANBAN]: NOTE_ENTITY };
/** The system fields every content entity carries (audit and soft delete). */
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};

const SECRET_CODE = "SECRETCODEXYZ";
const HIDDEN_CODE = "HIDDENTYPECODE";
const VISIBLE_CODE = "VISIBLECODE";
const SECRET_DEFAULT = "SECRET-ATTRIBUTE-DEFAULT";
const HIDDEN_DEFAULT = "HIDDEN-ATTRIBUTE-DEFAULT";
const VISIBLE_DEFAULT = "VISIBLE-ATTRIBUTE-DEFAULT";
const PRODUCT_TITLE = "PRODUCTTITLE";
const PUBLIC_CLIENT_CODE = "PUBCLIENTCODE";
const PRIVATE_CLIENT_CODE = "PRIVCLIENTCODE";

const field = (hid: string, name: string, fieldType: string, extra: Record<string, unknown> = {}): IValues =>
    ({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });

const CONFIGURATIONS: Array<IValues> = [
    { _hid: BUNDLE, type: "bundle", name: NAME, label: "Write preparation" },
    field(F.title, "title", "string"),
    field(F.code, "code", "string"),
    field(F.productType, "productType", "reference", { reference: { type: T("type") } }),
    // The production product sku (his masterdata product/sku.field.yml).
    field(F.sku, "sku", "serial", { optional: false, format: "{{context(record:/productType.code;defaultValue:ART)}}-P{{index(prepSku;5)}}" }),
    field(F.product, "product", "reference", { reference: { type: T("product") } }),
    // The production variant sku shape (his masterdata variant/sku.field.yml): two hops.
    field(F.vsku, "vsku", "serial", { optional: false, format: "{{context(record:/product.productType.code;defaultValue:)}}{{context(record:/product.title;defaultValue:X)}}-V{{index(prepVariantSku;5)}}" }),
    field(F.text, "text", "string"),
    field(F.tsku, "tsku", "serial", { optional: false, format: "{{context(record:/text.code;defaultValue:NONE)}}-T{{index(prepTextSku;5)}}" }),
    field(F.attributes, "attributes", "dynamicDocumentSchema"),
    field(F.source, "source", "reference", { reference: { type: T("type") } }),
    field(F.vals, "vals", "dynamicDocumentValues", { schemaSource: { referenceField: "source", schemaField: "attributes" } }),
    field(F.own, "own", "dynamicDocumentSchema", { inheritFrom: { referenceField: "source", schemaField: "attributes" } }),
    field(F.file, "file", "asset", { assetType: IMAGE_ASSET_TYPE }),
    field(F.rm, "rm", "referenceMultiple", { references: [{ type: T("type") }] }),
    field(F.holder, "holder", "reference", { reference: { type: T("holder") } }),
    field(F.backItem, "backItem", "referenceBackwards", { reference: { type: T("secret"), field: F.holder, fieldKey: "holder" } }),
    field(F.back, "back", "multiple", { items: F.backItem }),
    // The his article shape: a product's attributes inherit its product type's, and a line's values
    // are validated against the product's effective attributes.
    field(F.pattrs, "pattrs", "dynamicDocumentSchema", { inheritFrom: { referenceField: "productType", schemaField: "attributes" } }),
    field(F.pvals, "pvals", "dynamicDocumentValues", { schemaSource: { referenceField: "product", schemaField: "pattrs" } }),
    // A serial through two hops, as the variant sku: line → product → product type.
    field(F.lsku, "lsku", "serial", { optional: false, format: "{{context(record:/product.productType.code;defaultValue:ART)}}-L{{index(prepLineSku;5)}}" }),
    field(F.status, "status", "enumeration", { items: { open: "Open", done: "Done" } }),
    field(F.weight, "weight", "number"),
    field(F.client, "client", "reference", { reference: { type: T("client") } }),
    // Two serial shapes: a serial through a reference without a fallback,
    // and one with a fallback like the his sku formats.
    field(F.tno, "tno", "serial", { optional: false, format: "{{context(record:/client.code)}}-T{{index(prepTicket;4)}}" }),
    field(F.nno, "nno", "serial", { optional: false, format: "{{context(record:/client.code;defaultValue:NONE)}}-N{{index(prepNote;4)}}" }),
    { _hid: "Entity.6aea5f6b7886d9c2b52a92b6", type: "entity", bundle: BUNDLE, name: "secret", label: "Secret", fields: { ...SYSTEM_FIELDS, title: F.title, code: F.code, attributes: F.attributes, holder: F.holder } },
    { _hid: "Entity.6aea5f6b73684b46d2052571", type: "entity", bundle: BUNDLE, name: "type", label: "Type", fields: { ...SYSTEM_FIELDS, title: F.title, code: F.code, attributes: F.attributes } },
    { _hid: "Entity.6aea5f6bc29a1929c0f7a85e", type: "entity", bundle: BUNDLE, name: "product", label: "Product", fields: { ...SYSTEM_FIELDS, title: F.title, productType: F.productType, sku: F.sku, pattrs: F.pattrs } },
    { _hid: "Entity.6aea5f6cf64a52b7262d7e75", type: "entity", bundle: BUNDLE, name: "variant", label: "Variant", fields: { ...SYSTEM_FIELDS, title: F.title, product: F.product, vsku: F.vsku } },
    { _hid: "Entity.6aea5f6c9a87653abaf31142", type: "entity", bundle: BUNDLE, name: "texted", label: "Texted", fields: { ...SYSTEM_FIELDS, title: F.title, text: F.text, tsku: F.tsku } },
    { _hid: "Entity.6aea5f6c13d390ee0836b8c9", type: "entity", bundle: BUNDLE, name: "position", label: "Position", fields: { ...SYSTEM_FIELDS, title: F.title, source: F.source, vals: F.vals } },
    { _hid: "Entity.6aea5f6d8d22226defe74d29", type: "entity", bundle: BUNDLE, name: "child", label: "Child", fields: { ...SYSTEM_FIELDS, title: F.title, source: F.source, own: F.own } },
    { _hid: "Entity.6aea5f6c0afb908a34adb49e", type: "entity", bundle: BUNDLE, name: "holder", label: "Holder", fields: { ...SYSTEM_FIELDS, title: F.title, file: F.file, back: F.back } },
    { _hid: LINE_ENTITY, type: "entity", bundle: BUNDLE, name: "line", label: "Line", fields: { ...SYSTEM_FIELDS, title: F.title, product: F.product, pvals: F.pvals, lsku: F.lsku, status: F.status, weight: F.weight } },
    { _hid: CLIENT_ENTITY, type: "entity", bundle: BUNDLE, name: "client", label: "Client", fields: { ...SYSTEM_FIELDS, title: F.title, code: F.code } },
    { _hid: TICKET_ENTITY, type: "entity", bundle: BUNDLE, name: "ticket", label: "Ticket", fields: { ...SYSTEM_FIELDS, title: F.title, client: F.client, tno: F.tno, status: F.status, weight: F.weight } },
    { _hid: NOTE_ENTITY, type: "entity", bundle: BUNDLE, name: "note", label: "Note", fields: { ...SYSTEM_FIELDS, title: F.title, client: F.client, nno: F.nno, status: F.status, weight: F.weight } },
    // A stored referenceMultiple cannot be read back in the jest VM realm (mongoose's legacy shape):
    // the specs only write to it.
    { _hid: "Entity.6aea5f6db23056eeca0733d6", type: "entity", bundle: BUNDLE, name: "rmHolder", label: "RM holder", fields: { ...SYSTEM_FIELDS, title: F.title, rm: F.rm } },
];

const allow = (schema: string, actions: Array<string>, filter?: Record<string, unknown>): RolePermission =>
    ({ label: `${schema} ${actions.join(",")}`, type: "allow", schema, actions, ...(filter ? { filter: JSON.stringify(filter) } : {}) });

/** An attribute entry of a dynamic document schema. */
const entry = (name: string, fieldType: string, extra: Record<string, unknown> = {}): IValues =>
    ({ type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });

describe("The preparation pass of a write follows only what the record stores, as the writer reads it", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    /**
     * Creates and reads products, variants, texted records, positions, children and holders, updates
     * positions in bulk; creates, reads, updates and deletes lines (in bulk too); reads the types whose
     * title is "visible" and every product; nothing on secrets.
     */
    let attacker: IAccount;
    /** Creates and reads products; reads every type, but not its code. */
    let blind: IAccount;
    /** Reads, updates and bulk-edits lines; reads every type, but only the products titled "public". */
    let portal: IAccount;
    /** Creates, reads, updates, deletes and bulk-edits tickets and notes; reads only the clients titled "public". */
    let clerk: IAccount;
    /** Reads, updates and deletes tickets and notes; reads every client, but not its code. */
    let masked: IAccount;
    let secret: string;
    let visibleType: string;
    let hiddenType: string;
    let hiddenProduct: string;
    /** A product the attacker reads, whose attributes inherit from the hidden type. */
    let inheritingProduct: string;
    /** A product the portal may not read. */
    let privateProduct: string;
    /** Clients every role here reads, and one the clerk may not read. */
    let publicClient: string;
    let privateClient: string;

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
        const created = await signedInject(app, admin.key, "POST", `/api/content/${NAME}/${entity}`, payload);
        expect({ entity, status: created.statusCode, body: created.statusCode === 200 ? "" : created.body }).toEqual({ entity, status: 200, body: "" });
        return hidOf(created.json<IValues>()._hid);
    }

    /** A record as stored, read past every permission. */
    async function stored(entity: string, hid: string): Promise<IValues> {
        return (await ContentService.getInstance().getByNameAndId({ bundle: NAME, entity, id: hid })).cloneValues();
    }

    /** The records of a type as stored. */
    async function storedAll(entity: string): Promise<Array<IValues>> {
        return (await ContentService.getInstance().get(NAME, entity, { limit: 1000 })).data.map((content) => content.cloneValues());
    }

    const hexOf = (hid: string): string => hid.split(".")[1];

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        // Never reach a configured Meilisearch from a test.
        setSearchEngine(new InMemorySearchAdapter());
        ContentResolver.getInstance();
        app = await buildRestApp();

        ({ admin } = await installViaRest(app));
        attacker = await createAccount("attacker", [await roleWith("attacker", [
            allow(T("product"), ["create", "read"]),
            allow(T("type"), ["read"], { title: { $eq: "visible" } }),
            allow(T("variant"), ["create", "read"]),
            allow(T("texted"), ["create", "read"]),
            allow(T("position"), ["create", "read", "update", "bulkOperations"]),
            allow(T("child"), ["create", "read"]),
            allow(T("holder"), ["create", "read"]),
            allow(T("rmHolder"), ["create", "read"]),
            allow(T("line"), ["create", "read", "update", "delete", "bulkOperations"]),
        ])], admin.hid);
        blind = await createAccount("blind", [await roleWith("blind", [
            allow(T("product"), ["create", "read"]),
            allow(T("type"), ["read"]),
            { label: "no type codes", type: "disallow", schema: T("type"), actions: ["read"], fields: ["code"] },
        ])], admin.hid);
        portal = await createAccount("portal", [await roleWith("portal", [
            allow(T("type"), ["read"]),
            allow(T("product"), ["read"], { title: { $eq: "public" } }),
            allow(T("line"), ["read", "update", "bulkOperations"]),
        ])], admin.hid);
        clerk = await createAccount("clerk", [await roleWith("clerk", [
            allow(T("client"), ["read"], { title: { $eq: "public" } }),
            allow(T("ticket"), ["create", "read", "update", "delete", "bulkOperations"]),
            allow(T("note"), ["create", "read", "update", "delete", "bulkOperations"]),
        ])], admin.hid);
        masked = await createAccount("masked", [await roleWith("masked", [
            allow(T("client"), ["read"]),
            { label: "no client codes", type: "disallow", schema: T("client"), actions: ["read"], fields: ["code"] },
            allow(T("ticket"), ["read", "update", "delete"]),
            allow(T("note"), ["read", "update", "delete"]),
        ])], admin.hid);

        secret = await create("secret", {
            title: "secret", code: SECRET_CODE,
            attributes: { width: entry("width", "number"), secretEntry: entry("secretEntry", "string", { defaultValue: SECRET_DEFAULT }) },
        });
        visibleType = await create("type", {
            title: "visible", code: VISIBLE_CODE,
            attributes: { width: entry("width", "number"), visibleEntry: entry("visibleEntry", "string", { defaultValue: VISIBLE_DEFAULT }) },
        });
        hiddenType = await create("type", {
            title: "hidden", code: HIDDEN_CODE,
            attributes: { width: entry("width", "number"), hiddenEntry: entry("hiddenEntry", "string", { defaultValue: HIDDEN_DEFAULT }) },
        });
        hiddenProduct = await create("product", { title: PRODUCT_TITLE, productType: hiddenType });
        inheritingProduct = await create("product", { title: "inheriting", productType: hiddenType, pattrs: { extra: entry("extra", "string") } });
        privateProduct = await create("product", { title: "private", productType: visibleType, pattrs: { extra: entry("extra", "string") } });
        publicClient = await create("client", { title: "public", code: PUBLIC_CLIENT_CODE });
        privateClient = await create("client", { title: "private", code: PRIVATE_CLIENT_CODE });
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    /** A response as status and, when it failed, its body (so a failure names its message). */
    const outcome = (response: { statusCode: number; body: string }): { status: number; body: string } =>
        ({ status: response.statusCode, body: response.statusCode === 200 ? "" : response.body });
    const OK = { status: 200, body: "" };

    /**
     * Stores a record the way one written before its serial field existed is stored: without its
     * serial, so the next write's preparation pass generates it.
     */
    async function storedWithoutSerial(entity: string, serial: string, values: IValues): Promise<string> {
        const tenant = String((await ContentService.getInstance().get("system", "tenants", { limit: 1 })).data[0]?.values?._hid ?? "");
        const built = ContentService.getInstance().getContentSchemaByName(NAME, entity).build({
            ...values, createdBy: admin.hid, updatedBy: admin.hid, createdAt: new Date(), updatedAt: new Date(), tenant,
        }, undefined, { validationMode: ValidationMode.saveLoad });
        const created = await ContentService.getInstance().create(built);
        const hid = String(created.values._hid);
        expect((await stored(entity, hid))[serial]).toBeUndefined();
        return hid;
    }

    /**
     * The kanban views on lines, tickets and notes (only the configuration read is stubbed; the move
     * runs as on REST). Answers the spy, for the test to restore alone: TestSetup's own spies must stay.
     */
    function kanbanViews() {
        const views = ViewService.getInstance();
        const real = views.getViewById.bind(views);
        return jest.spyOn(views, "getViewById").mockImplementation((id: string) => KANBAN_ENTITIES[id]
            ? { entity: KANBAN_ENTITIES[id], viewType: { kanban: { columns: F.status, weight: F.weight } } } as unknown as View
            : real(id));
    }

    /** Runs a bulk operation to its end and answers its final state. */
    async function bulkRun(key: IAccount["key"], entity: string, body: Record<string, unknown>) {
        const run = await signedInject(app, key, "POST", `/api/content/${NAME}/${entity}/bulk`, { ...body, dryRun: false });
        expect({ status: run.statusCode, body: run.statusCode === 202 ? "" : run.body }).toEqual({ status: 202, body: "" });
        const runId = String(run.json<IValues>().runId);
        let state = BulkOperationDocumentService.getInstance().getRun(runId);
        for (let attempt = 0; attempt < 100 && (!state || state.status === "running"); attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 50));
            state = BulkOperationDocumentService.getInstance().getRun(runId);
        }
        return { status: state?.status, done: state?.done, failed: state?.failed, errors: state?.errors };
    }

    it("controls: the attacker reads neither the secret nor the hidden type", async () => {
        expect((await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/secret/${secret}`)).statusCode).toBe(403);
        expect((await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/type/${hiddenType}`)).statusCode).toBe(403);
        const types = await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/type`);
        expect(types.statusCode).toBe(200);
        expect(types.body).not.toContain(HIDDEN_CODE);
        const blindType = await signedInject(app, blind.key, "GET", `/api/content/${NAME}/type/${visibleType}`);
        expect(blindType.statusCode).toBe(200);
        expect(blindType.body).not.toContain(VISIBLE_CODE);
    });

    describe("a serial's record context", () => {
        /** What a product the caller creates with `productType` answers, reads back and stores. */
        async function productWith(key: IAccount["key"], productType: string): Promise<{ status: number; sku: unknown; read: unknown; stored: IValues | undefined; body: string }> {
            const created = await signedInject(app, key, "POST", `/api/content/${NAME}/product`, { title: "product", productType });
            if (created.statusCode !== 200) {
                return { status: created.statusCode, sku: undefined, read: undefined, stored: undefined, body: created.body };
            }
            const hid = hidOf(created.json<IValues>()._hid);
            const read = await signedInject(app, key, "GET", `/api/content/${NAME}/product/${hid}`);
            return { status: 200, sku: created.json<IValues>().sku, read: read.json<IValues>().sku, stored: await stored("product", hid), body: created.body + read.body };
        }

        it("reads the record of the declared type the writer may read (control)", async () => {
            const product = await productWith(attacker.key, visibleType);
            expect(product.status).toBe(200);
            expect(String(product.sku)).toMatch(new RegExp(`^${VISIBLE_CODE}-P\\d{5}$`));
            expect(product.read).toBe(product.sku);
        });

        it("follows a hid of another type only as the hid the field stores, which names no record", async () => {
            const product = await productWith(attacker.key, secret);
            expect(product.status).toBe(200);
            expect(String(product.sku)).toMatch(/^ART-P\d{5}$/);
            expect(product.read).toBe(product.sku);
            expect(String(product.stored?.productType)).toBe(`${T("type")}.${hexOf(secret)}`);
            expect(JSON.stringify(product)).not.toContain(SECRET_CODE);

            const asDeclared = await productWith(attacker.key, `${T("type")}.${hexOf(secret)}`);
            expect(String(asDeclared.sku)).toMatch(/^ART-P\d{5}$/);
        });

        it("does not read a record of the declared type the writer's record filter hides", async () => {
            const product = await productWith(attacker.key, hiddenType);
            expect(product.status).toBe(200);
            expect(String(product.sku)).toMatch(/^ART-P\d{5}$/);
            expect(product.read).toBe(product.sku);
            expect(String(product.stored?.productType)).toBe(hiddenType);
            expect(JSON.stringify(product)).not.toContain(HIDDEN_CODE);
        });

        it("does not read a field the writer's role hides", async () => {
            const product = await productWith(blind.key, visibleType);
            expect(product.status).toBe(200);
            expect(String(product.sku)).toMatch(/^ART-P\d{5}$/);
            expect(JSON.stringify(product)).not.toContain(VISIBLE_CODE);
        });

        it("judges every hop: a readable product does not open its hidden type", async () => {
            const variant = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/variant`, { title: "variant", product: hiddenProduct });
            expect(variant.statusCode).toBe(200);
            expect(variant.json<IValues>().vsku).toMatch(new RegExp(`^${PRODUCT_TITLE}-V\\d{5}$`));
            expect(String((await stored("variant", hidOf(variant.json<IValues>()._hid))).vsku)).not.toContain(HIDDEN_CODE);

            // Control: a writer who reads the type gets both hops.
            const asAdmin = await signedInject(app, admin.key, "POST", `/api/content/${NAME}/variant`, { title: "variant", product: hiddenProduct });
            expect(asAdmin.json<IValues>().vsku).toMatch(new RegExp(`^${HIDDEN_CODE}${PRODUCT_TITLE}-V\\d{5}$`));
        });

        it("follows references only: a hid in a string field is data", async () => {
            const texted = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/texted`, { title: "texted", text: visibleType });
            expect(texted.statusCode).toBe(200);
            expect(texted.json<IValues>().tsku).toMatch(/^NONE-T\d{5}$/);
            expect(texted.json<IValues>().text).toBe(visibleType);
        });
    });

    describe("a dynamic document's schema source", () => {
        /** The positions stored with `marker` in their values. */
        async function positionsCarrying(marker: string): Promise<Array<IValues>> {
            return (await storedAll("position")).filter((position) => JSON.stringify(position).includes(marker));
        }

        it("takes the schema and its defaults from a source the writer reads (control)", async () => {
            const created = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/position`, { title: "position", source: visibleType, vals: { width: 1 } });
            expect(created.statusCode).toBe(200);
            expect(created.json<IValues>().vals).toEqual({ width: 1, visibleEntry: VISIBLE_DEFAULT });
        });

        it("follows the source only at the declared type: a hid of another type names no record, on a create", async () => {
            const foreign = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/position`, { title: "position", source: secret, vals: { width: 1 } });
            expect(foreign.statusCode).toBe(400);
            expect(foreign.body).toContain("No schema could be resolved");
            expect(foreign.body).not.toContain(SECRET_DEFAULT);
            expect(await positionsCarrying(SECRET_DEFAULT)).toEqual([]);
        });

        it("reads a source of the declared type with system context, also one the writer may not read", async () => {
            // A dynamic document must not lose data, so its source resolves as for a writer who reads
            // it. The accepted gap: such a writer still gets the source's defaults in their own record.
            const hidden = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/position`, { title: "position", source: hiddenType, vals: { width: 1 } });
            expect({ status: hidden.statusCode, body: hidden.statusCode === 200 ? "" : hidden.body }).toEqual({ status: 200, body: "" });
            expect(hidden.json<IValues>().vals).toEqual({ width: 1, hiddenEntry: HIDDEN_DEFAULT });
        });

        it("follows the source only at the declared type on an update", async () => {
            const created = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/position`, { title: "position", source: visibleType, vals: { width: 1 } });
            const hid = hidOf(created.json<IValues>()._hid);

            const foreign = await signedInject(app, attacker.key, "PUT", `/api/content/${NAME}/position/${hid}`, { source: secret, vals: { width: 2 } });
            expect(foreign.statusCode).toBe(400);
            expect(foreign.body).not.toContain(SECRET_DEFAULT);
            const unchanged = await stored("position", hid);
            expect(String(unchanged.source)).toBe(visibleType);
            expect(JSON.stringify(unchanged)).not.toContain(SECRET_DEFAULT);

            const hidden = await signedInject(app, attacker.key, "PUT", `/api/content/${NAME}/position/${hid}`, { source: hiddenType, vals: { width: 2 } });
            expect({ status: hidden.statusCode, body: hidden.statusCode === 200 ? "" : hidden.body }).toEqual({ status: 200, body: "" });
            const after = await stored("position", hid);
            expect(String(after.source)).toBe(hiddenType);
            expect((after.vals as IValues).width).toBe(2);
        });

        it("follows the source only at the declared type in a bulk preview", async () => {
            const created = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/position`, { title: "position", source: visibleType, vals: { width: 1 } });
            const hid = hidOf(created.json<IValues>()._hid);

            const preview = async (operations: Array<{ field: string; operation: string; value: unknown }>) => signedInject(app, attacker.key, "POST", `/api/content/${NAME}/position/bulk`, {
                hids: [hid], dryRun: true, operations,
            });

            // A source of another type is followed only at the declared type, so the preview shows
            // nothing of the record it names.
            const foreign = await preview([{ field: "source", operation: "set", value: secret }]);
            expect(foreign.statusCode).toBe(200);
            expect(foreign.body).not.toContain(SECRET_DEFAULT);

            // A source of the declared type resolves with system context as on the run, so no error.
            const hidden = await preview([{ field: "source", operation: "set", value: hiddenType }]);
            expect(hidden.statusCode).toBe(200);
            expect(hidden.json<{ errors: Array<unknown> }>().errors).toEqual([]);

            // The values of a dynamic document are not offered by the bulk form, so they are refused.
            const values = await preview([{ field: "source", operation: "set", value: hiddenType }, { field: "vals", operation: "set", value: { width: 3 } }]);
            expect(values.statusCode).toBe(400);
            expect(values.body).toContain("The field vals cannot be edited in bulk");
        });

        it("checks an inherited schema of the declared type with system context, and none of another type", async () => {
            // Control: the readable parent defines visibleEntry as a string, an own number conflicts.
            const visible = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/child`, {
                title: "child", source: visibleType, own: { visibleEntry: entry("visibleEntry", "number") },
            });
            expect(visible.statusCode).toBe(400);

            // The parent the writer may not read is checked like any other, so the stored
            // schema never contradicts what it inherits.
            const hidden = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/child`, {
                title: "child", source: hiddenType, own: { hiddenEntry: entry("hiddenEntry", "number") },
            });
            expect(hidden.statusCode).toBe(400);

            // A hid of another type is followed as the declared type, which names no record: nothing to check.
            const foreign = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/child`, {
                title: "child", source: secret, own: { width: entry("width", "string") },
            });
            expect({ status: foreign.statusCode, body: foreign.statusCode === 200 ? "" : foreign.body }).toEqual({ status: 200, body: "" });
        });
    });

    describe("a writer who may not read a dynamic document's source or what it inherits: both read with system context", () => {
        /** A line as the admin writes it: values of the product's own entry and of the hidden type's entry. */
        async function adminLine(title: string, extra: Record<string, unknown> = {}): Promise<string> {
            return create("line", { title, product: inheritingProduct, pvals: { extra: "x", hiddenEntry: "ADMIN-SET" }, ...extra });
        }

        it("keeps the stored entries of a parent they may not read on an update, an echo save and a delete", async () => {
            const updated = await adminLine("by admin");
            const put = await signedInject(app, attacker.key, "PUT", `/api/content/${NAME}/line/${updated}`, { title: "edited by attacker" });
            expect({ status: put.statusCode, body: put.statusCode === 200 ? "" : put.body }).toEqual({ status: 200, body: "" });
            expect((await stored("line", updated)).pvals).toEqual({ extra: "x", hiddenEntry: "ADMIN-SET" });

            const read = await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/line/${updated}`);
            const echo = await signedInject(app, attacker.key, "PUT", `/api/content/${NAME}/line/${updated}`, read.json<IValues>());
            expect({ status: echo.statusCode, body: echo.statusCode === 200 ? "" : echo.body }).toEqual({ status: 200, body: "" });
            expect((await stored("line", updated)).pvals).toEqual({ extra: "x", hiddenEntry: "ADMIN-SET" });

            const deleted = await adminLine("deleted by attacker");
            const del = await signedInject(app, attacker.key, "DELETE", `/api/content/${NAME}/line/${deleted}`);
            expect({ status: del.statusCode, body: del.statusCode === 200 ? "" : del.body }).toEqual({ status: 200, body: "" });
            const afterDelete = await stored("line", deleted);
            expect(afterDelete.deleted).toBe(true);
            expect(afterDelete.pvals).toEqual({ extra: "x", hiddenEntry: "ADMIN-SET" });
        });

        it("updates a record whose source they may not read when the write leaves its values alone, and the bulk preview agrees with the run (the portal case)", async () => {
            const hid = await create("line", { title: "private line", product: privateProduct, pvals: { extra: "x", visibleEntry: "ADMIN-SET" } });
            expect((await signedInject(app, portal.key, "GET", `/api/content/${NAME}/product/${privateProduct}`)).statusCode).toBe(403);

            const put = await signedInject(app, portal.key, "PUT", `/api/content/${NAME}/line/${hid}`, { title: "renamed by portal" });
            expect({ status: put.statusCode, body: put.statusCode === 200 ? "" : put.body }).toEqual({ status: 200, body: "" });
            const read = await signedInject(app, portal.key, "GET", `/api/content/${NAME}/line/${hid}`);
            const echo = await signedInject(app, portal.key, "PUT", `/api/content/${NAME}/line/${hid}`, read.json<IValues>());
            expect({ status: echo.statusCode, body: echo.statusCode === 200 ? "" : echo.body }).toEqual({ status: 200, body: "" });

            const operations = [{ field: "title", operation: "set", value: "bulk by portal" }];
            const preview = await signedInject(app, portal.key, "POST", `/api/content/${NAME}/line/bulk`, { hids: [hid], dryRun: true, operations });
            expect(preview.statusCode).toBe(200);
            expect(preview.json<{ errors: Array<unknown> }>().errors).toEqual([]);

            const run = await signedInject(app, portal.key, "POST", `/api/content/${NAME}/line/bulk`, { hids: [hid], dryRun: false, operations });
            expect(run.statusCode).toBe(202);
            const runId = String(run.json<IValues>().runId);
            let state = BulkOperationDocumentService.getInstance().getRun(runId);
            for (let attempt = 0; attempt < 100 && (!state || state.status === "running"); attempt++) {
                await new Promise((resolve) => setTimeout(resolve, 50));
                state = BulkOperationDocumentService.getInstance().getRun(runId);
            }
            expect({ status: state?.status, done: state?.done, failed: state?.failed, errors: state?.errors }).toEqual({ status: "done", done: 1, failed: 0, errors: [] });

            const after = await stored("line", hid);
            expect(after.title).toBe("bulk by portal");
            expect(after.pvals).toEqual({ extra: "x", visibleEntry: "ADMIN-SET" });
        });
    });

    describe("a serial's record context behind a delete and a kanban move", () => {
        /** A line stored before its serial field existed, on the product the attacker reads, whose type they may not read. */
        const lineWithoutSerial = (title: string, weight: number): Promise<string> =>
            storedWithoutSerial("line", "lsku", { title, product: inheritingProduct, status: "open", weight });

        it("reads as the deleter reads it: what they may not read leaves the serial missing, and the delete goes through", async () => {
            const byAttacker = await lineWithoutSerial("legacy deleted by attacker", 801);
            const drawn = await CounterService.getInstance().peek("prepLineSku");
            const deleted = await signedInject(app, attacker.key, "DELETE", `/api/content/${NAME}/line/${byAttacker}`);
            expect(outcome(deleted)).toEqual(OK);
            expect(deleted.json<IValues>().lsku).toBeUndefined();
            expect(deleted.body).not.toContain(HIDDEN_CODE);
            const afterDelete = await stored("line", byAttacker);
            expect(afterDelete.deleted).toBe(true);
            expect(afterDelete.lsku).toBeUndefined();
            expect(await CounterService.getInstance().peek("prepLineSku")).toBe(drawn);

            // Control: a deleter who reads the type gets both hops.
            const byAdmin = await lineWithoutSerial("legacy deleted by admin", 802);
            const control = await signedInject(app, admin.key, "DELETE", `/api/content/${NAME}/line/${byAdmin}`);
            expect(control.statusCode).toBe(200);
            expect(String((await stored("line", byAdmin)).lsku)).toMatch(new RegExp(`^${HIDDEN_CODE}-L\\d{5}$`));
        });

        it("reads as the mover reads it, and keeps the stored entries of a parent the mover may not read", async () => {
            const view = kanbanViews();
            try {
                const legacy = await lineWithoutSerial("legacy moved by attacker", 811);
                const drawn = await CounterService.getInstance().peek("prepLineSku");
                const moved = await signedInject(app, attacker.key, "PUT", `/api/views/${LINE_KANBAN}/kanban/card`, { _hid: legacy, toColumn: "done", toIndex: 811 });
                expect(outcome(moved)).toEqual(OK);
                expect(moved.body).not.toContain(HIDDEN_CODE);
                const afterMove = await stored("line", legacy);
                expect(afterMove.status).toBe("done");
                expect(afterMove.weight).toBe(811);
                expect(afterMove.lsku).toBeUndefined();
                expect(await CounterService.getInstance().peek("prepLineSku")).toBe(drawn);

                // Control afterwards: a mover who reads the type generates the full serial of the same line.
                const back = await signedInject(app, admin.key, "PUT", `/api/views/${LINE_KANBAN}/kanban/card`, { _hid: legacy, toColumn: "open", toIndex: 811 });
                expect(back.statusCode).toBe(200);
                expect(String((await stored("line", legacy)).lsku)).toMatch(new RegExp(`^${HIDDEN_CODE}-L\\d{5}$`));

                // The move keeps the entries of the parent the mover may not read.
                const written = await create("line", { title: "admin card", product: inheritingProduct, pvals: { extra: "x", hiddenEntry: "ADMIN-SET" }, status: "open", weight: 813 });
                const card = await signedInject(app, attacker.key, "PUT", `/api/views/${LINE_KANBAN}/kanban/card`, { _hid: written, toColumn: "done", toIndex: 813 });
                expect(outcome(card)).toEqual(OK);
                const afterCard = await stored("line", written);
                expect(afterCard.status).toBe("done");
                expect(afterCard.pvals).toEqual({ extra: "x", hiddenEntry: "ADMIN-SET" });
            } finally {
                view.mockRestore();
            }
        });
    });

    describe("a serial the writer's read cannot fill, on a record that already exists", () => {
        /** Two shapes: a serial without a fallback (ticket) and one with a fallback (note). */
        const KINDS = [
            { entity: "ticket", serial: "tno", letter: "T", counter: "prepTicket", view: TICKET_KANBAN, weights: 1000 },
            { entity: "note", serial: "nno", letter: "N", counter: "prepNote", view: NOTE_KANBAN, weights: 3000 },
        ];
        const drawnOf = (name: string): Promise<number> => CounterService.getInstance().peek(name);

        for (const kind of KINDS) {
            const url = (hid: string): string => `/api/content/${NAME}/${kind.entity}/${hid}`;
            const legacy = (title: string, client: string, weight: number): Promise<string> =>
                storedWithoutSerial(kind.entity, kind.serial, { title, client, status: "open", weight });
            /** The full serial, generated through the client's code. */
            const full = (code: string): RegExp => new RegExp(`^${code}-${kind.letter}\\d{4}$`);

            describe(`${kind.entity} (${kind.entity === "ticket" ? "no fallback" : "fallback NONE"})`, () => {
                it("an update (the clerk's echo save) is stored and leaves the serial missing; the admin's save afterwards generates it", async () => {
                    const hid = await legacy("legacy echoed", privateClient, kind.weights + 1);
                    const drawn = await drawnOf(kind.counter);
                    const read = await signedInject(app, clerk.key, "GET", url(hid));
                    expect(read.statusCode).toBe(200);
                    expect(read.body).not.toContain(PRIVATE_CLIENT_CODE);

                    const echo = await signedInject(app, clerk.key, "PUT", url(hid), { ...read.json<IValues>(), title: "edited by clerk" });
                    expect(outcome(echo)).toEqual(OK);
                    expect(echo.json<IValues>()[kind.serial]).toBeUndefined();
                    const after = await stored(kind.entity, hid);
                    expect(after.title).toBe("edited by clerk");
                    expect(after[kind.serial]).toBeUndefined();
                    expect(await drawnOf(kind.counter)).toBe(drawn);

                    const adminRead = await signedInject(app, admin.key, "GET", url(hid));
                    const adminEcho = await signedInject(app, admin.key, "PUT", url(hid), adminRead.json<IValues>());
                    expect(outcome(adminEcho)).toEqual(OK);
                    expect(String((await stored(kind.entity, hid))[kind.serial])).toMatch(full(PRIVATE_CLIENT_CODE));
                });

                it("a delete by the clerk goes through and leaves the serial missing; the admin's delete generates it (control)", async () => {
                    const hid = await legacy("legacy deleted by clerk", privateClient, kind.weights + 2);
                    const drawn = await drawnOf(kind.counter);
                    const deleted = await signedInject(app, clerk.key, "DELETE", url(hid));
                    expect(outcome(deleted)).toEqual(OK);
                    expect(deleted.json<IValues>()[kind.serial]).toBeUndefined();
                    const after = await stored(kind.entity, hid);
                    expect(after.deleted).toBe(true);
                    expect(after[kind.serial]).toBeUndefined();
                    expect(await drawnOf(kind.counter)).toBe(drawn);

                    const byAdmin = await legacy("legacy deleted by admin", privateClient, kind.weights + 3);
                    const control = await signedInject(app, admin.key, "DELETE", url(byAdmin));
                    expect(outcome(control)).toEqual(OK);
                    expect(String((await stored(kind.entity, byAdmin))[kind.serial])).toMatch(full(PRIVATE_CLIENT_CODE));
                });

                it("a kanban move by the clerk is done and leaves the serial missing; the admin's move back generates it", async () => {
                    const view = kanbanViews();
                    try {
                        const hid = await legacy("legacy moved by clerk", privateClient, kind.weights + 10);
                        const drawn = await drawnOf(kind.counter);
                        const moved = await signedInject(app, clerk.key, "PUT", `/api/views/${kind.view}/kanban/card`, { _hid: hid, toColumn: "done", toIndex: kind.weights + 10 });
                        expect(outcome(moved)).toEqual(OK);
                        expect(moved.body).not.toContain(PRIVATE_CLIENT_CODE);
                        const after = await stored(kind.entity, hid);
                        expect({ status: after.status, weight: after.weight, serial: after[kind.serial] }).toEqual({ status: "done", weight: kind.weights + 10, serial: undefined });
                        expect(await drawnOf(kind.counter)).toBe(drawn);

                        const back = await signedInject(app, admin.key, "PUT", `/api/views/${kind.view}/kanban/card`, { _hid: hid, toColumn: "open", toIndex: kind.weights + 10 });
                        expect(outcome(back)).toEqual(OK);
                        expect(String((await stored(kind.entity, hid))[kind.serial])).toMatch(full(PRIVATE_CLIENT_CODE));
                    } finally {
                        view.mockRestore();
                    }
                });

                it("a field the writer's roles hide counts as withheld too: the masked role's save and delete leave the serial missing", async () => {
                    const echoed = await legacy("legacy echoed by masked", publicClient, kind.weights + 20);
                    const drawn = await drawnOf(kind.counter);
                    const read = await signedInject(app, masked.key, "GET", url(echoed));
                    expect(read.statusCode).toBe(200);
                    const echo = await signedInject(app, masked.key, "PUT", url(echoed), { ...read.json<IValues>(), title: "edited by masked" });
                    expect(outcome(echo)).toEqual(OK);
                    expect((await stored(kind.entity, echoed))[kind.serial]).toBeUndefined();

                    const deleted = await legacy("legacy deleted by masked", publicClient, kind.weights + 21);
                    const del = await signedInject(app, masked.key, "DELETE", url(deleted));
                    expect(outcome(del)).toEqual(OK);
                    expect((await stored(kind.entity, deleted))[kind.serial]).toBeUndefined();
                    expect(await drawnOf(kind.counter)).toBe(drawn);
                    expect(echo.body + del.body).not.toContain(PUBLIC_CLIENT_CODE);

                    // Control: the clerk reads the public client's code, so their delete generates the full serial.
                    const byClerk = await legacy("legacy deleted by clerk, readable client", publicClient, kind.weights + 22);
                    const control = await signedInject(app, clerk.key, "DELETE", url(byClerk));
                    expect(outcome(control)).toEqual(OK);
                    expect(String((await stored(kind.entity, byClerk))[kind.serial])).toMatch(full(PUBLIC_CLIENT_CODE));
                });
            });
        }

        it("a kanban move past a legacy neighbour moves the card and shifts the neighbour, whose serial stays missing", async () => {
            const view = kanbanViews();
            try {
                const own = await create("ticket", { title: "own", client: publicClient, status: "open", weight: 2000 });
                expect(String((await stored("ticket", own)).tno)).toMatch(new RegExp(`^${PUBLIC_CLIENT_CODE}-T\\d{4}$`));
                const neighbour = await storedWithoutSerial("ticket", "tno", { title: "legacy neighbour", client: privateClient, status: "open", weight: 2001 });
                const drawn = await drawnOf("prepTicket");

                const moved = await signedInject(app, clerk.key, "PUT", `/api/views/${TICKET_KANBAN}/kanban/card`, { _hid: own, toColumn: "done", toIndex: 2002 });
                expect(outcome(moved)).toEqual(OK);
                const card = await stored("ticket", own);
                expect({ status: card.status, weight: card.weight }).toEqual({ status: "done", weight: 2002 });
                const shifted = await stored("ticket", neighbour);
                expect({ weight: shifted.weight, tno: shifted.tno }).toEqual({ weight: 2000, tno: undefined });
                expect(await drawnOf("prepTicket")).toBe(drawn);
            } finally {
                view.mockRestore();
            }
        });

        it("a bulk run (an edit that carries the reference, and a delete) goes through and leaves the serial missing", async () => {
            const edited = await storedWithoutSerial("ticket", "tno", { title: "legacy bulk edited", client: privateClient, status: "open", weight: 2100 });
            const deleted = await storedWithoutSerial("ticket", "tno", { title: "legacy bulk deleted", client: privateClient, status: "open", weight: 2101 });
            const drawn = await drawnOf("prepTicket");
            const operations = [
                { field: "client", operation: "set", value: privateClient },
                { field: "title", operation: "set", value: "bulk by clerk" },
            ];

            const preview = await signedInject(app, clerk.key, "POST", `/api/content/${NAME}/ticket/bulk`, { hids: [edited], dryRun: true, operations });
            expect(preview.statusCode).toBe(200);
            expect(preview.json<{ errors: Array<unknown> }>().errors).toEqual([]);
            expect(await bulkRun(clerk.key, "ticket", { hids: [edited], operations })).toEqual({ status: "done", done: 1, failed: 0, errors: [] });
            const afterEdit = await stored("ticket", edited);
            expect({ title: afterEdit.title, tno: afterEdit.tno }).toEqual({ title: "bulk by clerk", tno: undefined });

            expect(await bulkRun(clerk.key, "ticket", { hids: [deleted], action: "delete" })).toEqual({ status: "done", done: 1, failed: 0, errors: [] });
            const afterDelete = await stored("ticket", deleted);
            expect({ deleted: afterDelete.deleted, tno: afterDelete.tno }).toEqual({ deleted: true, tno: undefined });
            expect(await drawnOf("prepTicket")).toBe(drawn);
        });

        it("a create keeps its rule: the refusal naming the path without a fallback, the fallback with one", async () => {
            const refused = await signedInject(app, clerk.key, "POST", `/api/content/${NAME}/ticket`, { title: "created by clerk", client: privateClient });
            expect(refused.statusCode).toBe(400);
            expect(refused.json<{ message: string }>().message).toContain('The serial format could not resolve "record:/client.code"');
            expect(refused.body).not.toContain(PRIVATE_CLIENT_CODE);
            expect((await storedAll("ticket")).filter((ticket) => ticket.title === "created by clerk")).toEqual([]);

            const note = await signedInject(app, clerk.key, "POST", `/api/content/${NAME}/note`, { title: "created by clerk", client: privateClient });
            expect(outcome(note)).toEqual(OK);
            expect(note.json<IValues>().nno).toMatch(/^NONE-N\d{4}$/);
            expect(note.body).not.toContain(PRIVATE_CLIENT_CODE);
        });
    });

    describe("a reference of a type its field does not take", () => {
        it("is refused for an asset slot, a backwards reference and a referenceMultiple", async () => {
            const before = (await storedAll("holder")).length;

            const asset = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/holder`, { title: "holder", file: secret });
            expect(asset.statusCode).toBe(400);
            const back = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/holder`, { title: "holder", back: [visibleType] });
            expect(back.statusCode).toBe(400);
            expect((await storedAll("holder")).length).toBe(before);

            const multiple = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/rmHolder`, { title: "rm", rm: secret });
            expect(multiple.statusCode).toBe(400);
            expect(await storedAll("rmHolder")).toEqual([]);
        });

        it("is taken when it names the type the field takes (control)", async () => {
            const assetHid = `Content__system__assets.${crypto.randomBytes(12).toString("hex")}`;
            const holder = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/holder`, { title: "holder", file: assetHid, back: [secret] });
            expect({ status: holder.statusCode, body: holder.statusCode === 200 ? "" : holder.body }).toEqual({ status: 200, body: "" });
            expect(String((await stored("holder", hidOf(holder.json<IValues>()._hid))).file)).toBe(assetHid);
        });
    });
});
