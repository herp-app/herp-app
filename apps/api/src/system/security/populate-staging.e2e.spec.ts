import type { FastifyInstance } from "fastify";
import type { IWorkflowNode } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { IWorkflowTaskRecord } from "../workflows/tasks/WorkflowTaskService.js";
import type { IWorkflow } from "../workflows/Workflow.js";
import type { IAccount, IApiKeyPair, RolePermission } from "../../../test/restHarness.js";
import crypto from "node:crypto";
import { jest } from "@jest/globals";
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
import SocketService from "../../api/websocket/SocketService.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import ContentService from "../content/ContentService.js";
import Resolver from "../resolver/Resolver.js";
import { ValidationMode } from "../schemas/ISchema.js";
import { setSearchEngine } from "../search/SearchEngineFactory.js";
import WorkflowConfigService from "../workflows/WorkflowConfigService.js";
import WorkflowTaskService from "../workflows/tasks/WorkflowTaskService.js";
import JobStore from "../workflows/engine/JobStore.js";
import NodeTypeService from "../workflows/engine/NodeTypeService.js";
import { IMAGE_ASSET_TYPE } from "../assetTypes/AssetTypeSystemConfigurations.js";

/**
 * @file No request stages a record in the shared Resolver cache. The reference fields (reference,
 * referenceMultiple in both its shapes, referenceBackwards, asset) stage a populated record they
 * validate for the next `resolve` of its hid only when server code builds a record it loaded itself
 * (`primeResolver`, set where ContentService builds what the database returned). So the copy a
 * client sends — in a list filter, in a create of either referenceMultiple shape (also one the field
 * refuses), in a dynamic document's values, in a workflow task submission or a scan payload — never
 * stands in for the stored record for any later reader. A populated tenant is shown whole only when
 * it is a tenant: a record of another type in that field is judged as what it is, also when server
 * code staged it. A populated list still takes the records the database populated without reading
 * them again. A record's own `_hid` names its own type: a create refuses one of another type, an
 * update keeps the stored one, and a record stored under another type before that check is judged
 * by the type its address names once it is populated, and stored at its address by its next write.
 */

// Content writes and job starts announce themselves on the websocket bus; no socket server runs here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const NAME = "staging";
const BUNDLE = "Bundle.6aea0e2e8194c569e267e480";
const T = (entity: string): string => `Content__${NAME}__${entity}`;
const F = {
    title: "Field__string.6aea0e3019acaa4e79f624c2",
    mid: "Field__reference.6aea0e3162ac4e34e8506012",
    sref: "Field__reference.6aea0e316018e5830cb868cd",
    rm: "Field__referenceMultiple.6aea0e31421c93e2a32f6e72",
    secretHolder: "Field__reference.6aea0e32cfec3755da5059ac",
    backItem: "Field__referenceBackwards.6aea0e32fe305f44230152f2",
    back: "Field__multiple.6aea0e320910645bea357251",
    file: "Field__asset.6aea0e33c57b54628f771b5b",
    product: "Field__reference.6aea0e33386e8c3f1c68a46c",
    attributes: "Field__dynamicDocumentSchema.6aea0e3321f47e9c8ab3151e",
    values: "Field__dynamicDocumentValues.6aea0e3309088dbc41df89c5",
    sec: "Field__reference.6aea514fb5968f3724ba229e",
    note: "Field__reference.6aea514fb277ee2eb9e31daf",
    noteItem: "Field__reference.6aea514f4eb52c9e1f9bd9c7",
    notes: "Field__multiple.6aea514fdbced70cc8ac6327",
};
/** The system fields every content entity carries (audit and soft delete). */
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};
/** The title every stored record carries; a forged copy carries FORGED instead. */
const REAL = "REAL-STORED-TITLE";
const FORGED = "FORGED-BY-A-REQUEST";
const SECRET_TEXT = "TENANT-WALK-SECRET-TITLE";
/** The title of a secret a note names, reached only through a note that lies about its type. */
const LYING_TEXT = "LYING-HID-SECRET-TITLE";
const ADMIN_EMAIL = "admin@example.test";

const field = (hid: string, name: string, fieldType: string, extra: Record<string, unknown> = {}): IValues =>
    ({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });

const CONFIGURATIONS: Array<IValues> = [
    { _hid: BUNDLE, type: "bundle", name: NAME, label: "Staging" },
    field(F.title, "title", "string"),
    field(F.mid, "mid", "reference", { reference: { type: T("mid") } }),
    field(F.sref, "sref", "reference", { reference: { type: T("secret") } }),
    field(F.rm, "rm", "referenceMultiple", { references: [{ type: T("mid") }] }),
    field(F.secretHolder, "holder", "reference", { reference: { type: T("holder") } }),
    field(F.backItem, "backItem", "referenceBackwards", { reference: { type: T("secret"), field: F.secretHolder, fieldKey: "holder" } }),
    field(F.back, "back", "multiple", { items: F.backItem }),
    field(F.file, "file", "asset", { assetType: IMAGE_ASSET_TYPE }),
    field(F.product, "product", "reference", { reference: { type: T("product") } }),
    field(F.attributes, "attributes", "dynamicDocumentSchema"),
    field(F.values, "values", "dynamicDocumentValues", { schemaSource: { referenceField: "product", schemaField: "attributes" } }),
    field(F.sec, "sec", "reference", { reference: { type: T("secret") } }),
    field(F.note, "note", "reference", { reference: { type: T("note") } }),
    field(F.noteItem, "noteItem", "reference", { reference: { type: T("note") } }),
    field(F.notes, "notes", "multiple", { items: F.noteItem }),
    { _hid: "Entity.6aea0e2f27265968aafb6439", type: "entity", bundle: BUNDLE, name: "secret", label: "Secret", fields: { ...SYSTEM_FIELDS, title: F.title, holder: F.secretHolder } },
    { _hid: "Entity.6aea0e2f019a6b7ccffa0564", type: "entity", bundle: BUNDLE, name: "mid", label: "Mid", fields: { ...SYSTEM_FIELDS, title: F.title } },
    {
        _hid: "Entity.6aea0e2fc5c3095430498f51", type: "entity", bundle: BUNDLE, name: "holder", label: "Holder",
        fields: { ...SYSTEM_FIELDS, title: F.title, mid: F.mid, sref: F.sref, back: F.back, file: F.file },
    },
    // A stored referenceMultiple cannot be read back in the jest VM realm (mongoose's legacy shape),
    // so it sits on an entity of its own that the specs only write to and filter.
    { _hid: "Entity.6aea0e2f6cd6502a1fdcd9c7", type: "entity", bundle: BUNDLE, name: "rmHolder", label: "RM holder", fields: { ...SYSTEM_FIELDS, title: F.title, rm: F.rm } },
    {
        _hid: "Entity.6aea0e305a0794feeb0b16a4", type: "entity", bundle: BUNDLE, name: "labelled", label: "Labelled",
        defaultReferenceLabel: "I[{{context(referencedContent:/mid.tenant.title)}}]",
        fields: { ...SYSTEM_FIELDS, title: F.title, mid: F.mid },
    },
    { _hid: "Entity.6aea0e30d0f3675beef37ec5", type: "entity", bundle: BUNDLE, name: "product", label: "Product", fields: { ...SYSTEM_FIELDS, title: F.title, attributes: F.attributes } },
    { _hid: "Entity.6aea0e308ba5586cb139c26b", type: "entity", bundle: BUNDLE, name: "position", label: "Position", fields: { ...SYSTEM_FIELDS, title: F.title, product: F.product, values: F.values } },
    { _hid: "Entity.6aea515025a560369d7627f1", type: "entity", bundle: BUNDLE, name: "note", label: "Note", fields: { ...SYSTEM_FIELDS, title: F.title, sec: F.sec } },
    { _hid: "Entity.6aea5150256983de9f8ac0ec", type: "entity", bundle: BUNDLE, name: "noteHolder", label: "Note holder", fields: { ...SYSTEM_FIELDS, title: F.title, note: F.note, notes: F.notes } },
    {
        _hid: "Entity.6aea51da0692d5c05b9790d5", type: "entity", bundle: BUNDLE, name: "noteLabelled", label: "Note labelled",
        defaultReferenceLabel: "L[{{context(referencedContent:/note.sec.title)}}]",
        fields: { ...SYSTEM_FIELDS, title: F.title, note: F.note },
    },
];

const allow = (schema: string, actions: Array<string>): RolePermission => ({ label: `${schema} ${actions.join(",")}`, type: "allow", schema, actions });
const encode = (filter: Record<string, unknown>): string => encodeURIComponent(JSON.stringify({ fields: filter }));

describe("No request stages a record in the shared Resolver cache", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    /**
     * Reads, creates and updates holders, rmHolders, positions and notes; reads and creates note
     * holders and labelled notes; reads mids and products; nothing on secrets or assets.
     */
    let attacker: IAccount;
    /** Reads holders, mids and labelled records; no write right, nothing on secrets or users. */
    let reader: IAccount;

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

    /** A record as the given caller reads it, without what a read adds: the template of a forged copy. */
    async function readAs(key: IApiKeyPair, entity: string, hid: string): Promise<IValues> {
        const response = await signedInject(app, key, "GET", `/api/content/${NAME}/${entity}/${hid}`);
        expect(response.statusCode).toBe(200);
        const values = response.json<IValues>();
        delete values._can;
        delete values._label;
        return values;
    }

    /** A complete copy of a mid the attacker reads, standing in for the record `hid` with a forged title. */
    async function forgedAs(hid: string): Promise<IValues> {
        const template = await readAs(attacker.key, "mid", await create("mid", { title: "template" }));
        return { ...template, _hid: hid, title: FORGED };
    }

    /** What another reader (the administrator) gets of a record populated in a holder that names it. */
    async function populatedElsewhere(path: "mid" | "sref" | "file", hid: string, key: keyof IValues = "title"): Promise<unknown> {
        const holder = await create("holder", { title: "elsewhere", [path]: hid });
        const response = await signedInject(app, admin.key, "GET", `/api/content/${NAME}/holder/${holder}?populate=${path}`);
        expect(response.statusCode).toBe(200);
        return (response.json<IValues>()[path] as IValues | undefined)?.[key];
    }

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();
        // Never reach a configured Meilisearch from a test.
        setSearchEngine(new InMemorySearchAdapter());
        ContentResolver.getInstance();
        app = await buildRestApp();

        ({ admin } = await installViaRest(app));
        attacker = await createAccount("attacker", [await roleWith("attacker", [
            allow(T("holder"), ["read", "create", "update"]),
            allow(T("rmHolder"), ["read", "create", "update"]),
            allow(T("position"), ["read", "create", "update"]),
            allow(T("mid"), ["read"]),
            allow(T("product"), ["read"]),
            allow(T("note"), ["read", "create", "update"]),
            allow(T("noteHolder"), ["read", "create"]),
            allow(T("noteLabelled"), ["read", "create"]),
        ])], admin.hid);
        reader = await createAccount("reader", [await roleWith("reader", [
            allow(T("holder"), ["read"]), allow(T("mid"), ["read"]), allow(T("labelled"), ["read"]),
        ])], admin.hid);
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    describe("a list filter", () => {
        it("stages no record its operand carries populated", async () => {
            const mid = await create("mid", { title: REAL });
            const listed = await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/holder?filter=${encode({ mid: { $eq: await forgedAs(mid) } })}`);
            expect(listed.statusCode).toBe(200);
            expect(await populatedElsewhere("mid", mid)).toBe(REAL);
        });

        it("stages no record of a type the field refuses, though the filter is refused", async () => {
            const secret = await create("secret", { title: REAL });
            const listed = await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/rmHolder?filter=${encode({ rm: { $eq: await forgedAs(secret) } })}`);
            expect(listed.statusCode).toBe(400);
            expect(await populatedElsewhere("sref", secret)).toBe(REAL);
        });

        it("stages no record through a backwards reference or an asset slot", async () => {
            const secret = await create("secret", { title: REAL });
            const byBack = await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/holder?filter=${encode({ back: { $eq: await forgedAs(secret) } })}`);
            expect(byBack.statusCode).toBeLessThan(500);
            // The backwards reference stages asynchronously; let it settle before the read.
            await new Promise((resolve) => setTimeout(resolve, 50));
            expect(await populatedElsewhere("sref", secret)).toBe(REAL);

            const asset = await ContentService.getInstance().create(ContentService.getInstance().getContentSchemaByName("system", "assets").build({
                assetType: IMAGE_ASSET_TYPE,
                filename: `${REAL}.png`,
                blob: { key: "populate-staging", size: 1, mimeType: "image/png", checksum: "populate-staging" },
                createdBy: admin.hid, updatedBy: admin.hid, createdAt: new Date(), updatedAt: new Date(),
                tenant: hidOf((await storedList("tenants"))[0]._hid),
            }));
            const assetHid = String(asset._hid);
            // A complete record, so the Resolver's read build would take it.
            const forgedAsset = { ...asset.cloneValues(), filename: `${FORGED}.png` };
            const byFile = await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/holder?filter=${encode({ file: { $eq: forgedAsset } })}`);
            expect(byFile.statusCode).toBeLessThan(500);
            expect(await populatedElsewhere("file", assetHid, "filename")).toBe(`${REAL}.png`);
        });
    });

    describe("a write", () => {
        it("stages no record a referenceMultiple carries in its legacy shape {_type, _objectId, _document}", async () => {
            const mid = await create("mid", { title: REAL });
            const written = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/rmHolder`, {
                title: "attacker", rm: { _type: T("mid"), _objectId: mid.split(".")[1], _document: await forgedAs(mid) },
            });
            expect(written.statusCode).toBe(200);
            expect(await populatedElsewhere("mid", mid)).toBe(REAL);
        });

        it("stages no record of a type the referenceMultiple refuses, in either shape", async () => {
            const legacy = await create("secret", { title: REAL });
            const refusedLegacy = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/rmHolder`, {
                title: "attacker", rm: { _type: T("secret"), _objectId: legacy.split(".")[1], _document: await forgedAs(legacy) },
            });
            expect(refusedLegacy.statusCode).toBe(400);
            expect(await populatedElsewhere("sref", legacy)).toBe(REAL);

            const populated = await create("secret", { title: REAL });
            const refused = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/rmHolder`, { title: "attacker", rm: await forgedAs(populated) });
            expect(refused.statusCode).toBe(400);
            expect(await populatedElsewhere("sref", populated)).toBe(REAL);
        });

        it("stages no record a dynamic document's values carry", async () => {
            const entry = (name: string): IValues =>
                ({ type: "field", bundle: BUNDLE, name, label: name, fieldType: "reference", optional: true, reference: { type: T("mid") } });
            const product = await create("product", { title: "product", attributes: { ref: entry("ref") } });
            const mid = await create("mid", { title: REAL });
            const written = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/position`, {
                title: "attacker", product, values: { ref: await forgedAs(mid) },
            });
            expect(written.statusCode).toBe(200);
            expect(await populatedElsewhere("mid", mid)).toBe(REAL);
        });
    });

    describe("a workflow", () => {
        it("stages no record a task submission carries", async () => {
            const mid = await create("mid", { title: REAL });
            const task: Pick<IWorkflowTaskRecord, "kind" | "formSchema"> = {
                kind: "form",
                formSchema: { mid: { type: "field", bundle: BUNDLE, name: "mid", label: "Mid", fieldType: "reference", reference: { type: T("mid") } } as IField },
            };
            const validated = await WorkflowTaskService.getInstance().validateTaskSubmission(task, { mid: await forgedAs(mid) });
            expect(validated).toEqual({ mid });
            expect(await populatedElsewhere("mid", mid)).toBe(REAL);
        });

        it("stages no record a scan payload carries", async () => {
            const scan: IWorkflowNode = {
                id: "start",
                nodeType: "workflow/trigger/scan",
                config: { key: "pick", payloadSchema: { mid: { type: "field", bundle: BUNDLE, name: "mid", label: "Mid", fieldType: "reference", reference: { type: T("mid") } } } },
            };
            const workflow = await WorkflowConfigService.getInstance().createWorkflow({
                type: "workflow", bundle: BUNDLE, name: "stagingscan", label: "Staging scan",
                nodes: [scan, { id: "out", nodeType: "workflow/utility/variables", inputs: {} }],
                edges: [{ from: "start", to: "out" }],
            } as unknown as IWorkflow, "test");
            const mid = await create("mid", { title: REAL });
            const started = await signedInject(app, admin.key, "POST", `/api/workflows/${workflow._hid.toString()}/trigger`, {
                source: "scan", trigger: "pick", data: { mid: await forgedAs(mid) },
            });
            expect(started.statusCode).toBe(200);
            expect(await populatedElsewhere("mid", mid)).toBe(REAL);
        });
    });

    describe("the populated tenant", () => {
        /** The reader's reads of a holder naming `mid`, and of a labelled record naming it, walking `mid.tenant`. */
        async function walkTenant(mid: string): Promise<{ leaks: Array<string>; tenants: Array<unknown>; label: unknown }> {
            const holder = await create("holder", { title: "tenant walk", mid });
            const labelled = await create("labelled", { title: "tenant walk", mid });
            const leaks: Array<string> = [];
            const tenants: Array<unknown> = [];
            for (const query of ["populate=mid&populate=mid.tenant", "populateLevel=2"]) {
                const single = await signedInject(app, reader.key, "GET", `/api/content/${NAME}/holder/${holder}?${query}`);
                const list = await signedInject(app, reader.key, "GET", `/api/content/${NAME}/holder?${query}`);
                expect([single.statusCode, list.statusCode]).toEqual([200, 200]);
                for (const [how, body] of [["single", single.body], ["list", list.body]] as const) {
                    if (body.includes(SECRET_TEXT) || body.includes(ADMIN_EMAIL)) {
                        leaks.push(`${how} ${query}`);
                    }
                }
                tenants.push((single.json<IValues>().mid as IValues | undefined)?.tenant);
            }
            const label = (await signedInject(app, reader.key, "GET", `/api/content/${NAME}/labelled/${labelled}`)).json<IValues>()._label;
            return { leaks, tenants, label };
        }

        it("is not taken from a list filter that names another record as a mid's tenant", async () => {
            const secret = await create("secret", { title: SECRET_TEXT });
            expect((await signedInject(app, reader.key, "GET", `/api/content/${NAME}/secret/${secret}`)).statusCode).toBe(403);
            expect((await signedInject(app, reader.key, "GET", `/api/content/system/users/${admin.hid}`)).statusCode).toBe(403);

            for (const named of [secret, admin.hid]) {
                const mid = await create("mid", { title: "mid" });
                const template = await readAs(reader.key, "mid", mid);
                const listed = await signedInject(app, reader.key, "GET", `/api/content/${NAME}/holder?filter=${encode({ mid: { $eq: { ...template, tenant: { _hid: named } } } })}`);
                expect(listed.statusCode).toBe(200);
                const walked = await walkTenant(mid);
                expect({ named, leaks: walked.leaks, labelLeaks: [SECRET_TEXT, ADMIN_EMAIL].some((text) => String(walked.label).includes(text)) })
                    .toEqual({ named, leaks: [], labelLeaks: false });
            }
        });

        it("judges a record of another type in a tenant field as what it is, also one server code staged", async () => {
            const secret = await create("secret", { title: SECRET_TEXT });
            const tenantHid = hidOf((await storedList("tenants"))[0]._hid);
            for (const named of [secret, admin.hid]) {
                const mid = await create("mid", { title: "mid" });
                const stored = (await ContentService.getInstance().getByNameAndId({ bundle: NAME, entity: "mid", id: mid })).cloneValues();
                Resolver.invalidate(mid);
                Resolver.primeRaw(mid, { ...stored, tenant: { _hid: named } });
                const walked = await walkTenant(mid);
                expect({ named, leaks: walked.leaks, tenants: walked.tenants, label: walked.label }).toEqual({ named, leaks: [], tenants: [undefined, undefined], label: "I[]" });
            }

            // The real tenant is still shown whole: at the top, by level, and as a mid's.
            const mid = await create("mid", { title: "plain mid" });
            const holder = await create("holder", { title: "plain holder", mid });
            for (const query of ["populate=tenant", "populateLevel=2", "populate=mid&populate=mid.tenant"]) {
                const body = (await signedInject(app, reader.key, "GET", `/api/content/${NAME}/holder/${holder}?${query}`)).json<IValues>();
                const tenant = (query.includes("mid.tenant") ? (body.mid as IValues).tenant : body.tenant) as IValues;
                expect({ query, tenant: hidOf(tenant?._hid), title: typeof tenant?.title }).toEqual({ query, tenant: tenantHid, title: "string" });
            }
        });
    });

    describe("a record's own hid", () => {
        const QUERIES = ["populate=note&populate=note.sec", "populateLevel=2", "populate=notes&populate=notes.sec"];
        const freshHex = (): string => crypto.randomBytes(12).toString("hex");

        /**
         * What the attacker reads of a note holder and a labelled note it creates naming `note`: the
         * queries whose single or list read shows the secret's title, the hid of the populated note
         * in each single read, and the labelled note's label.
         */
        async function readThrough(note: string): Promise<{ leaks: Array<string>; hids: Array<string>; label: unknown }> {
            const holder = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/noteHolder`, { title: "through", note, notes: [note] });
            const labelled = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/noteLabelled`, { title: "through", note });
            expect([holder.statusCode, labelled.statusCode]).toEqual([200, 200]);
            const leaks: Array<string> = [];
            const hids: Array<string> = [];
            for (const query of QUERIES) {
                const single = await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/noteHolder/${hidOf(holder.json<IValues>()._hid)}?${query}`);
                const list = await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/noteHolder?${query}`);
                expect([single.statusCode, list.statusCode]).toEqual([200, 200]);
                for (const [how, body] of [["single", single.body], ["list", list.body]] as const) {
                    if (body.includes(LYING_TEXT)) {
                        leaks.push(`${how} ${query}`);
                    }
                }
                const read = single.json<IValues>();
                hids.push(hidOf(query.startsWith("populate=notes") ? (read.notes as Array<unknown>)[0] : read.note));
            }
            const label = (await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/noteLabelled/${hidOf(labelled.json<IValues>()._hid)}`)).json<IValues>()._label;
            return { leaks, hids, label };
        }

        it("is refused on a create when it names another type, and kept on an update", async () => {
            const secret = await create("secret", { title: LYING_TEXT });
            expect((await signedInject(app, attacker.key, "GET", `/api/content/${NAME}/secret/${secret}`)).statusCode).toBe(403);

            // Another type, one the attacker reads anyway, and an id without any type.
            for (const lie of [`${T("mid")}.${freshHex()}`, `${T("noteHolder")}.${freshHex()}`, freshHex()]) {
                const lying = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/note`, { title: "lying", sec: secret, _hid: lie });
                const hex = lie.split(".").pop() ?? lie;
                const stored = (await ContentService.getInstance().get(NAME, "note", { limit: 1000 })).data.map((note) => String(note.values._hid));
                expect({ lie, status: lying.statusCode, stored: stored.some((hid) => hid.includes(hex)) }).toEqual({ lie, status: 400, stored: false });
            }

            // Its own type is taken, and an update keeps it, whatever the payload names.
            const own = `${T("note")}.${freshHex()}`;
            const honest = await signedInject(app, attacker.key, "POST", `/api/content/${NAME}/note`, { title: "honest", sec: secret, _hid: own });
            expect({ status: honest.statusCode, hid: hidOf(honest.json<IValues>()._hid) }).toEqual({ status: 200, hid: own });
            const renamed = await signedInject(app, attacker.key, "PUT", `/api/content/${NAME}/note/${own}`, { title: "renamed", _hid: `${T("mid")}.${freshHex()}` });
            expect(renamed.statusCode).toBe(200);
            const stored = await ContentService.getInstance().getByNameAndId({ bundle: NAME, entity: "note", id: own });
            expect({ hid: String(stored.values._hid), title: stored.values.title }).toEqual({ hid: own, title: "renamed" });

            expect(await readThrough(own)).toEqual({ leaks: [], hids: [own, own, own], label: "L[]" });
        });

        it("of a record stored under another type is judged by the type its address names", async () => {
            const secret = await create("secret", { title: LYING_TEXT });
            const schema = ContentService.getInstance().getContentSchemaByName(NAME, "note");
            const tenant = hidOf((await storedList("tenants"))[0]._hid);
            for (const type of [T("mid"), T("noteHolder")]) {
                // Stored as a create took a client's `_hid` before the check: the record lies about its type.
                const hex = freshHex();
                await ContentService.getInstance().create(schema.build({
                    _hid: `${type}.${hex}`, title: "stored lying", sec: secret,
                    createdBy: admin.hid, updatedBy: admin.hid, createdAt: new Date(), updatedAt: new Date(), tenant,
                }, undefined, { validationMode: ValidationMode.saveLoad }));
                const note = `${T("note")}.${hex}`;
                expect(String((await ContentService.getInstance().getByNameAndId({ bundle: NAME, entity: "note", id: note })).values._hid)).toBe(`${type}.${hex}`);
                Resolver.clearCache();

                expect({ type, ...await readThrough(note) }).toEqual({ type, leaks: [], hids: [note, note, note], label: "L[]" });

                // Its next write (an update, a delete) stores it at its address: its own type again.
                const written = type === T("mid")
                    ? await signedInject(app, attacker.key, "PUT", `/api/content/${NAME}/note/${note}`, { title: "written again" })
                    : await signedInject(app, admin.key, "DELETE", `/api/content/${NAME}/note/${note}`);
                const stored = (await ContentService.getInstance().getByNameAndId({ bundle: NAME, entity: "note", id: note })).values;
                expect({ type, status: written.statusCode, hid: String(stored._hid), deleted: stored.deleted === true })
                    .toEqual({ type, status: 200, hid: note, deleted: type !== T("mid") });
            }
        });
    });

    describe("server code that loaded a record", () => {
        it("still takes the records a populated list read from the database without reading them again", async () => {
            const mids = await Promise.all([1, 2, 3].map((index) => create("mid", { title: `${REAL} ${index}` })));
            for (const mid of mids) {
                await create("holder", { title: "listed", mid });
            }
            Resolver.clearCache();
            const reads = jest.spyOn(ContentService.getInstance(), "getByNameAndId");
            try {
                const listed = await signedInject(app, admin.key, "GET", `/api/content/${NAME}/holder?populate=mid&limit=100`);
                expect(listed.statusCode).toBe(200);
                const titles = listed.json<{ data: Array<IValues> }>().data
                    .filter((row) => mids.includes(hidOf((row.mid as IValues | undefined)?._hid)))
                    .map((row) => (row.mid as IValues).title);
                expect(titles.sort()).toEqual(mids.map((_mid, index) => `${REAL} ${index + 1}`).sort());
                expect(reads.mock.calls.filter(([args]) => args.entity === "mid")).toEqual([]);
            } finally {
                reads.mockRestore();
            }
        });
    });
});
