import type { FastifyInstance } from "fastify";
import type { IMobileTrigger, IWorkflowNode } from "herp-types";
import type { IWorkflow } from "../Workflow.js";
import type { IValues } from "../../fields/BaseCollection.js";
import type { IListResponse } from "../../utils/query/IQuery.js";
import type User from "../../user/User.js";
import type { IApiKeyPair, RolePermission } from "../../../../test/restHarness.js";
import { buildScanTriggerCode, parseScanCode } from "herp-types";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import {
    buildRestApp,
    createAccount,
    installViaRest,
    signedInject,
    useSameRealmStructuredClone,
} from "../../../../test/restHarness.js";
import InMemorySearchAdapter from "../../../adapters/search/InMemorySearchAdapter.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import { setSearchEngine } from "../../search/SearchEngineFactory.js";
import { getHid } from "../../utils/helper.js";
import SocketService from "../../../api/websocket/SocketService.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";
import PermissionService from "../../permissions/PermissionService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import UserService from "../../user/UserService.js";
import TenantService from "../../tenants/TenantService.js";

/**
 * @file End-to-end tests of the scan trigger: a scanned herp code starts the workflow with source
 * `scan` and the payload validated by the node's payload schema (unknown fields dropped, `{{…}}`
 * kept literal), the typed trigger errors over REST (400 invalid or oversize payload, 404 unknown
 * workflow or key, 409 disabled, 403 for a non-executor before any payload check), save-time
 * validation of key and payload fields, resolver-only keyed permission registration, that
 * scan triggers never show up as mobile cards, and that a moment in a dateOnly payload field is
 * cut to its day in the zone of the request's tenant.
 */

const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const SCAN = "workflow/trigger/scan";
const ORDER = "Content__sales__orders.62fdfc4ef03c9f6631ad5b8f";

describe("Scan trigger e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sales" });
    let counter = 0;
    let app: FastifyInstance;

    useSameRealmStructuredClone();

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();
        // Never reach a configured Meilisearch from a test.
        setSearchEngine(new InMemorySearchAdapter());
        ContentResolver.getInstance();
        app = await buildRestApp();
    });
    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]));
    }

    /** A legacy field map: a reference, a number, a string list and a string whose field would
     *  resolve expressions if the payload were not user input. */
    function payloadSchema(): Record<string, unknown> {
        const reference = { ...ConfigurationGenerator.fields.fieldReference({ type: "Content__sales__orders" }), name: "order" };
        const count = { ...ConfigurationGenerator.fields.fieldNumber(), name: "count", optional: true };
        const tags = {
            ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()),
            name: "tags",
            optional: true,
        };
        const note = { ...ConfigurationGenerator.fields.fieldString(), name: "note", optional: true, expressions: { mode: "resolve" } };
        return { order: reference, count, tags, note };
    }

    function scanNode(config: Record<string, unknown> = {}, id: string = "start"): IWorkflowNode {
        return { id, nodeType: SCAN, config: { key: "pick", payloadSchema: payloadSchema(), ...config } };
    }

    async function createWorkflow(
        triggers: IWorkflowNode[],
        meta: Partial<IWorkflow> = {},
    ): Promise<{ hid: string; name: string }> {
        const name = `scantriggered${counter++}`;
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name,
            label: "Scan triggered",
            ...meta,
            nodes: [
                ...triggers,
                { id: "out", nodeType: "workflow/utility/variables", inputs: { note: "{{context(trigger:data/note)}}" } },
            ],
            edges: triggers.map(trigger => ({ from: trigger.id, to: "out" })),
        } as unknown as IWorkflow, "test");
        return { hid: workflow._hid.toString(), name };
    }

    async function accountWith(adminKey: IApiKeyPair, adminHid: string, title: string, permissions: RolePermission[]): Promise<IApiKeyPair> {
        const role = await signedInject(app, adminKey, "POST", "/api/content/system/roles", { title, type: "custom", permissions });
        expect(role.statusCode).toBe(200);
        return (await createAccount(title.toLowerCase(), [getHid(role.json<IValues>())], adminHid)).key;
    }

    it("starts with source scan and the validated, typed payload; unknown fields are dropped", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { hid } = await createWorkflow([scanNode()]);

        // The phone sends what it parsed from the printed code.
        const scanned = parseScanCode(buildScanTriggerCode({
            workflow: hid,
            key: "pick",
            data: { order: ORDER, count: 3, tags: ["a", "b"], removedField: "x" },
        }));
        expect(scanned).toBeDefined();
        const result = await WorkflowResolver.getInstance().triggerWorkflow(
            scanned!.workflow, scanned!.data, user, undefined, scanned!.key, { source: "scan" },
        );
        expect(result.jobId).toBeTruthy();
        await RunnerHost.getInstance().drainOnce();

        const job = await JobStore.getInstance().getById(result.jobId as string);
        expect(job?.status).toBe("done");
        expect(job?.context.trigger.source).toBe("scan");
        expect(job?.context.trigger.actor).toBe(user._hid.toString());
        expect(job?.context.trigger.data).toEqual({ order: ORDER, count: 3, tags: ["a", "b"] });
    });

    it("keeps {{…}} in a scanned value literal, even on a field set to resolve expressions", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { hid } = await createWorkflow([scanNode()]);

        const literal = "{{context(trigger:actor)}}";
        const result = await WorkflowResolver.getInstance().triggerWorkflow(
            hid, { order: ORDER, note: literal }, user, undefined, "pick", { source: "scan" },
        );
        await RunnerHost.getInstance().drainOnce();
        const job = await JobStore.getInstance().getById(result.jobId as string);
        expect(job?.status).toBe("done");
        expect((job?.context.trigger.data as Record<string, unknown>).note).toBe(literal);
        // A node reading the value gets the text, not the actor.
        expect(job?.context.vars.note).toBe(literal);
    });

    it("cuts a moment in a dateOnly payload field to its day in the zone of the request's tenant", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const tenant = "Content__system__tenants.6b0602809423629940d313c7";
        test.spy(TenantService.getInstance(), "getTimeZone")
            .mockImplementation(async (hid?: string) => hid === tenant ? "Europe/Berlin" : undefined);
        const day = { ...ConfigurationGenerator.fields.fieldString(), fieldType: "dateOnly", name: "day" };
        const { hid } = await createWorkflow([scanNode({ payloadSchema: { day } })]);

        const result = await WorkflowResolver.getInstance().triggerWorkflow(
            hid, { day: "2026-11-23T23:30:00Z" }, user, tenant, "pick", { source: "scan" },
        );
        const job = await JobStore.getInstance().getById(result.jobId as string);
        expect(job?.context.trigger.data).toEqual({ day: "2026-11-24" });
    });

    it("a trigger without payload schema takes an empty payload only", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { hid } = await createWorkflow([scanNode({ payloadSchema: undefined })]);

        const empty = await WorkflowResolver.getInstance().triggerWorkflow(hid, undefined, user, undefined, "pick", { source: "scan" });
        expect(empty.jobId).toBeTruthy();
        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            hid, { order: ORDER }, user, undefined, "pick", { source: "scan" },
        )).rejects.toThrow(/takes no payload/);

        // The designer's payload editor writes a field-less blob once every field is removed:
        // it saves and behaves like no payload schema.
        const fieldless = { fields: [], form: { entity: { fields: {} } } };
        const blob = await createWorkflow([scanNode({ payloadSchema: fieldless })]);
        const fromBlob = await WorkflowResolver.getInstance().triggerWorkflow(blob.hid, undefined, user, undefined, "pick", { source: "scan" });
        expect(fromBlob.jobId).toBeTruthy();
        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            blob.hid, { order: ORDER }, user, undefined, "pick", { source: "scan" },
        )).rejects.toThrow(/takes no payload/);
    });

    it("answers 400, 404, 409 and 403 over REST", async () => {
        const { admin } = await installViaRest(app);
        const { hid, name } = await createWorkflow([scanNode()]);
        const disabled = await createWorkflow([scanNode()], { disabled: true });
        const bare = await createWorkflow([scanNode({ payloadSchema: undefined })]);
        const trigger = (key: IApiKeyPair, workflow: string, body: Record<string, unknown>) =>
            signedInject(app, key, "POST", `/api/workflows/${workflow}/trigger`, { source: "scan", trigger: "pick", ...body });

        const started = await trigger(admin.key, hid, { data: { order: ORDER, count: 2 } });
        expect(started.statusCode).toBe(200);
        expect(started.json<{ jobId?: string }>().jobId).toBeTruthy();

        // Invalid payloads: wrong type, missing required field, oversize, payload without schema.
        expect((await trigger(admin.key, hid, { data: { order: ORDER, count: "many" } })).statusCode).toBe(400);
        expect((await trigger(admin.key, hid, { data: { count: 2 } })).statusCode).toBe(400);
        expect((await trigger(admin.key, hid, { data: { order: "not a hid" } })).statusCode).toBe(400);
        const oversize = await trigger(admin.key, hid, { data: { order: ORDER, note: "x".repeat(1024) } });
        expect(oversize.statusCode).toBe(400);
        expect(oversize.json<{ message: string }>().message).toMatch(/at most 1024/);
        expect((await trigger(admin.key, bare.hid, { data: { order: ORDER } })).statusCode).toBe(400);

        // Unknown workflow or key: 404, message kept.
        const unknownWorkflow = await trigger(admin.key, "Workflow.65f1c2d3e4f5a6b7c8d9e0f1", { data: {} });
        expect(unknownWorkflow.statusCode).toBe(404);
        expect(unknownWorkflow.json<{ message: string }>().message).toBe("Workflow Workflow.65f1c2d3e4f5a6b7c8d9e0f1 not found");
        const unknownKey = await trigger(admin.key, hid, { trigger: "other", data: {} });
        expect(unknownKey.statusCode).toBe(404);
        expect(unknownKey.json<{ message: string }>().message).toMatch(/has no scan trigger with key "other"/);

        // Disabled: 409.
        const off = await trigger(admin.key, disabled.hid, { data: { order: ORDER } });
        expect(off.statusCode).toBe(409);
        expect(off.json<{ message: string }>().message).toMatch(/is disabled/);

        // A non-executor is refused before the payload is looked at.
        const outsider = await accountWith(admin.key, admin.hid, "Outsider", [
            { label: "Other", type: "allow", schema: "Workflow__sales__other", actions: ["execute"] },
        ]);
        expect((await trigger(outsider, hid, { data: { order: ORDER } })).statusCode).toBe(403);
        expect((await trigger(outsider, hid, { data: { count: "many", note: "x".repeat(2048) } })).statusCode).toBe(403);

        // The keyed grant is enough.
        const scanner = await accountWith(admin.key, admin.hid, "Scanner", [
            { label: "Pick", type: "allow", schema: `Workflow__sales__${name}__pick`, actions: ["execute"] },
        ]);
        expect((await trigger(scanner, hid, { data: { order: ORDER } })).statusCode).toBe(200);
    });

    it("is never listed as a mobile card", async () => {
        const { admin } = await installViaRest(app);
        const { hid } = await createWorkflow([
            scanNode(),
            { id: "card", nodeType: "workflow/trigger/mobile", label: "Card", config: { key: "card" } },
        ]);
        const response = await signedInject(app, admin.key, "GET", "/api/workflows/mobile-triggers");
        expect(response.statusCode).toBe(200);
        const cards = response.json<IListResponse<IMobileTrigger>>().data.filter(card => card.workflow === hid);
        expect(cards.map(card => card.trigger)).toEqual(["card"]);
    });

    it("validates key and payload fields at save time", async () => {
        await expect(createWorkflow([scanNode({ key: undefined })])).rejects.toThrow(/needs a key/);
        await expect(createWorkflow([scanNode({ key: "has space" })])).rejects.toThrow(/needs a key/);
        await expect(createWorkflow([scanNode({ key: "k".repeat(65) })])).rejects.toThrow(/needs a key/);
        await expect(createWorkflow([scanNode({}, "a"), scanNode({}, "b")])).rejects.toThrow(/share the key/);
        await expect(createWorkflow([scanNode({ payloadSchema: { broken: true } })])).rejects.toThrow(/unreadable or empty/);

        const nested = { ...ConfigurationGenerator.fields.fieldDocument({}), name: "nested" };
        await expect(createWorkflow([scanNode({ payloadSchema: { nested } })])).rejects.toThrow(/has the type document/);
        const rows = { ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldDocument({})), name: "rows" };
        await expect(createWorkflow([scanNode({ payloadSchema: { rows } })])).rejects.toThrow(/list of document values/);
        // A code carries lists only as text: number lists could never be filled.
        const counts = { ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldNumber()), name: "counts" };
        await expect(createWorkflow([scanNode({ payloadSchema: { counts } })])).rejects.toThrow(/list of number values/);

        const enumeration = { ...ConfigurationGenerator.fields.fieldEnumeration(), name: "size" };
        const flag = { ...ConfigurationGenerator.fields.fieldBoolean(), name: "flag" };
        await expect(createWorkflow([scanNode({ payloadSchema: { size: enumeration, flag } })])).resolves.toBeDefined();
        await expect(createWorkflow([scanNode({ payloadSchema: undefined, key: "A-z_0.9" })])).resolves.toBeDefined();
    });

    it("the resolver registers the keyed execute permission", async () => {
        const user = privilegedUser();
        const name = `scanregistered${counter++}`;
        await WorkflowResolver.getInstance().createWorkflow({
            type: "workflow",
            bundle: bundle._hid.toString(),
            name,
            label: "Registered",
            nodes: [scanNode({ key: "shelf" })],
            edges: [],
        } as unknown as IWorkflow, user, "test");
        const keyed = PermissionService.getInstance().getPermissions()
            .find(p => p.schemaName === `Workflow__sales__${name}__shelf`);
        expect(keyed?.label).toBe("Permission to execute the trigger shelf of the workflow {{t(Registered)}}");
    });
});
