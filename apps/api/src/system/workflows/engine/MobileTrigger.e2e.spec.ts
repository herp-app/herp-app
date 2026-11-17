import type { FastifyInstance } from "fastify";
import type { IFieldWidget, IMobileTrigger, IWorkflowNode } from "herp-types";
import type { IWorkflow } from "../Workflow.js";
import type { IValues } from "../../fields/BaseCollection.js";
import type { IListResponse } from "../../utils/query/IQuery.js";
import type { INodeTypeDescriptor } from "./NodeType.js";
import type User from "../../user/User.js";
import type { IApiKeyPair, RolePermission } from "../../../../test/restHarness.js";
import { jest } from "@jest/globals";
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
import BundleService from "../../bundles/BundleService.js";
import PermissionService from "../../permissions/PermissionService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import UserService from "../../user/UserService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import EventLogService from "../../eventLogs/EventLogService.js";

/**
 * @file End-to-end tests of the mobile trigger: starting via the mobile source, the card list
 * filtered by the execute chain (keys, disabled workflows, missing bundles, ambiguous yml keys),
 * label/description/icon fallbacks and sort order, save-time key validation, resolver-only
 * permission registration, and the populated icon/color widgets of `GET /api/workflows/nodeTypes`
 * (input widgets, as an app node's prompt input carries them, too).
 */

const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const MOBILE = "workflow/trigger/mobile";

/**
 * Mobile trigger e2e: the phone lists the mobile triggers the caller may
 * execute (getMobileTriggers) and starts one through the generic external
 * trigger entry with source "mobile". The last tests go over the real REST
 * stack (GET /api/workflows/nodeTypes and /api/workflows/mobile-triggers).
 */
describe("Mobile trigger e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sales" });
    const brokenBundle = ConfigurationGenerator.bundles.bundle({ name: "broken" });
    let counter = 0;
    let app: FastifyInstance;

    useSameRealmStructuredClone();

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(brokenBundle);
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

    /** The caller's cards of the given workflows only — the workflows of
     *  earlier tests stay registered. */
    async function cardsOf(user: User, workflowHids: string[]): Promise<IMobileTrigger[]> {
        const list = await WorkflowResolver.getInstance().getMobileTriggers(user);
        expect(list.length).toBe(list.data.length);
        return list.data.filter(card => workflowHids.includes(card.workflow));
    }

    function executor(...schemas: string[]): User {
        return test.createUser(ContentGenerator.users.user(
            schemas.map(schema => ContentGenerator.users.permission(schema, ["execute"])),
        ));
    }

    async function createWorkflow(
        triggers: IWorkflowNode[],
        meta: Partial<IWorkflow> = {},
    ): Promise<{ hid: string; name: string }> {
        const name = `mobiletriggered${counter++}`;
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name,
            label: "Mobile triggered",
            ...meta,
            nodes: [
                ...triggers,
                { id: "out", nodeType: "workflow/utility/variables", inputs: { actor: "{{context(trigger:actor)}}" } },
            ],
            edges: triggers.map(trigger => ({ from: trigger.id, to: "out" })),
        } as unknown as IWorkflow, "test");
        return { hid: workflow._hid.toString(), name };
    }

    it("starts via the mobile source and publishes the actor", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { hid } = await createWorkflow([{ id: "start", nodeType: MOBILE, config: { key: "scan" } }]);

        const result = await WorkflowResolver.getInstance().triggerWorkflow(
            hid, { code: "4711" }, user, undefined, "scan", { source: "mobile" },
        );
        expect(result.jobId).toBeTruthy();
        await RunnerHost.getInstance().drainOnce();

        const job = await JobStore.getInstance().getById(result.jobId as string);
        expect(job?.status).toBe("done");
        expect(job?.context.trigger.actor).toBe(user._hid.toString());
        expect(job?.context.trigger.data).toEqual({ code: "4711" });
    });

    it("manual and mobile sources do not select each other's triggers", async () => {
        const user = privilegedUser();
        const mobileOnly = await createWorkflow([{ id: "start", nodeType: MOBILE }]);
        const manualOnly = await createWorkflow([{ id: "start", nodeType: "workflow/trigger/manual" }]);

        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            mobileOnly.hid, undefined, user, undefined, undefined, { source: "manual" },
        )).rejects.toThrow(/no manual trigger/);
        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            manualOnly.hid, undefined, user, undefined, undefined, { source: "mobile" },
        )).rejects.toThrow(/no mobile trigger/);
    });

    it("lists only the triggers the execute chain grants", async () => {
        const { hid, name } = await createWorkflow([
            { id: "a", nodeType: MOBILE, config: { key: "scan" } },
            { id: "b", nodeType: MOBILE, config: { key: "count" } },
        ]);

        const none = await WorkflowResolver.getInstance().getMobileTriggers(executor("Workflow__sales__other"));
        expect(none).toEqual({ data: [], length: 0 });

        const base = await WorkflowResolver.getInstance().getMobileTriggers(executor(`Workflow__sales__${name}`));
        expect(base.data.map(card => card.trigger).sort()).toEqual(["count", "scan"]);
        expect(base.length).toBe(2);
        expect(base.data.every(card => card.workflow === hid)).toBe(true);

        const keyed = await WorkflowResolver.getInstance().getMobileTriggers(executor(`Workflow__sales__${name}__scan`));
        expect(keyed.data.map(card => card.trigger)).toEqual(["scan"]);

        // The listed card is startable with exactly the grant that listed it.
        const scoped = executor(`Workflow__sales__${name}__scan`);
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(scoped);
        const started = await WorkflowResolver.getInstance().triggerWorkflow(
            keyed.data[0].workflow, undefined, scoped, undefined, keyed.data[0].trigger, { source: "mobile" },
        );
        expect(started.jobId).toBeTruthy();
    });

    it("skips disabled workflows and workflows whose bundle does not resolve", async () => {
        const active = await createWorkflow([{ id: "start", nodeType: MOBILE }], { label: "Active" });
        const disabled = await createWorkflow([{ id: "start", nodeType: MOBILE }], { label: "Disabled", disabled: true });
        const broken = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: brokenBundle._hid.toString(),
            name: `mobilebroken${counter++}`,
            label: "Broken",
            nodes: [{ id: "start", nodeType: MOBILE }],
            edges: [],
        } as unknown as IWorkflow, "test");

        // The bundle of the broken workflow disappears after save. Restored
        // explicitly: TestSetup only clears spies between tests.
        const bundles = BundleService.getInstance();
        const original = bundles.getBundleById.bind(bundles);
        const spy = jest.spyOn(bundles, "getBundleById").mockImplementation(id =>
            String(id) === broken.bundle.toString() ? undefined as unknown as ReturnType<typeof original> : original(id));
        try {
            const cards = await cardsOf(privilegedUser(), [active.hid, disabled.hid, broken._hid.toString()]);
            expect(cards.map(card => card.workflow)).toEqual([active.hid]);
        } finally {
            spy.mockRestore();
        }
    });

    it("falls back to the workflow's label/description/icon and sorts ungrouped first", async () => {
        const { hid } = await createWorkflow([
            { id: "a", nodeType: MOBILE, label: "Zeta", config: { key: "z" } },
            { id: "b", nodeType: MOBILE, config: { key: "plain" } },
            {
                id: "c", nodeType: MOBILE, label: "Count stock",
                config: { key: "c", group: "  Warehouse  ", description: "Own text", icon: "inventory", color: "#ff0000" },
            },
            { id: "d", nodeType: MOBILE, label: "Alpha", config: { key: "d", group: "Office" } },
            { id: "e", nodeType: MOBILE, label: "Blank group", config: { key: "e", group: "   " } },
        ], { label: "Stock", description: "Workflow text", icon: "warehouse" });

        const cards = await cardsOf(privilegedUser(), [hid]);
        expect(cards.map(card => [card.group ?? "", card.label])).toEqual([
            ["", "Blank group"],
            ["", "Stock"],
            ["", "Zeta"],
            ["Office", "Alpha"],
            ["Warehouse", "Count stock"],
        ]);
        const plain = cards.find(card => card.trigger === "plain");
        expect(plain).toEqual({
            workflow: hid, trigger: "plain", label: "Stock", description: "Workflow text", icon: "warehouse", weight: 0,
        });
        const configured = cards.find(card => card.trigger === "c");
        expect(configured).toMatchObject({
            label: "Count stock", description: "Own text", icon: "inventory", color: "#ff0000", group: "Warehouse",
        });
        expect(cards.find(card => card.trigger === "e")).not.toHaveProperty("group");
    });

    it("orders cards by weight: groups by their lowest card weight, cards by weight, ties by title", async () => {
        const { hid } = await createWorkflow([
            { id: "a", nodeType: MOBILE, label: "Alpha", config: { key: "a", group: "Office", weight: 5 } },
            { id: "b", nodeType: MOBILE, label: "Beta", config: { key: "b", group: "Office", weight: 1 } },
            { id: "c", nodeType: MOBILE, label: "Count", config: { key: "c", group: "Warehouse", weight: -2 } },
            { id: "d", nodeType: MOBILE, label: "Delta", config: { key: "d", group: "Warehouse" } },
            { id: "e", nodeType: MOBILE, label: "Echo", config: { key: "e", weight: 3 } },
            { id: "f", nodeType: MOBILE, label: "Foxtrot", config: { key: "f" } },
            { id: "g", nodeType: MOBILE, label: "Golf", config: { key: "g", weight: "high" } },
        ], { label: "Weighted" });

        const cards = await cardsOf(privilegedUser(), [hid]);
        expect(cards.map(card => [card.group ?? "", card.label, card.weight])).toEqual([
            ["", "Foxtrot", 0],
            ["", "Golf", 0],
            ["", "Echo", 3],
            ["Warehouse", "Count", -2],
            ["Warehouse", "Delta", 0],
            ["Office", "Beta", 1],
            ["Office", "Alpha", 5],
        ]);
    });

    it("rejects duplicate keys and several keyless mobile triggers at save time", async () => {
        await expect(createWorkflow([
            { id: "a", nodeType: MOBILE, config: { key: "same" } },
            { id: "b", nodeType: MOBILE, config: { key: "same" } },
        ])).rejects.toThrow(/share the key/);
        await expect(createWorkflow([
            { id: "a", nodeType: MOBILE },
            { id: "b", nodeType: MOBILE },
        ])).rejects.toThrow(/several mobile triggers require distinct keys/);
    });

    it("lists only cards the start path selects when unvalidated yml has ambiguous keys", async () => {
        // Workflows loaded from yml (boot, reload, app install) skip the
        // save-time key validation — simulated by overriding the nodes.
        const { hid } = await createWorkflow([{ id: "start", nodeType: MOBILE, config: { key: "seed" } }]);
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(hid);
        if (!workflow) { throw new Error("workflow missing"); }
        const override = (nodes: IWorkflowNode[]): void => {
            Object.defineProperty(workflow, "nodes", { get: () => nodes, configurable: true });
        };
        try {
            override([
                { id: "a", nodeType: MOBILE, label: "A", config: { key: "scan" } },
                { id: "b", nodeType: MOBILE, label: "B", config: { key: "scan" } },
            ]);
            expect((await cardsOf(privilegedUser(), [hid])).map(card => card.label)).toEqual(["A"]);

            override([
                { id: "a", nodeType: MOBILE, label: "Keyless" },
                { id: "b", nodeType: MOBILE, label: "Keyed", config: { key: "count" } },
            ]);
            expect((await cardsOf(privilegedUser(), [hid])).map(card => [card.label, card.trigger])).toEqual([["Keyed", "count"]]);

            override([
                { id: "a", nodeType: MOBILE, label: "One" },
                { id: "b", nodeType: MOBILE, label: "Two" },
            ]);
            expect(await cardsOf(privilegedUser(), [hid])).toEqual([]);
        } finally {
            Reflect.deleteProperty(workflow, "nodes");
        }
    });

    it("the resolver registers the keyed execute permission on create and update", async () => {
        const user = privilegedUser();
        const resolver = WorkflowResolver.getInstance();
        const name = `mobileregistered${counter++}`;
        const created = await resolver.createWorkflow({
            type: "workflow",
            bundle: bundle._hid.toString(),
            name,
            label: "Registered",
            nodes: [{ id: "a", nodeType: MOBILE, config: { key: "scan" } }],
            edges: [],
        } as unknown as IWorkflow, user, "test");
        const registered = (): string[] => PermissionService.getInstance().getPermissions().map(p => p.schemaName);
        expect(registered()).toContain(`Workflow__sales__${name}__scan`);

        await resolver.updateWorkflow(created._hid.toString(), {
            nodes: [
                { id: "a", nodeType: MOBILE, config: { key: "scan" } },
                { id: "b", nodeType: MOBILE, config: { key: "count" } },
            ],
        }, user, "test");
        expect(registered()).toContain(`Workflow__sales__${name}__count`);
        // The first registration wins (PermissionService.register), so the
        // resolver's label proves the resolver registered the keyed schema.
        const keyed = PermissionService.getInstance().getPermissions()
            .find(p => p.schemaName === `Workflow__sales__${name}__count`);
        expect(keyed?.label).toBe("Permission to execute the trigger count of the workflow {{t(Registered)}}");
    });

    it("WorkflowTriggerService registers no execute permission anymore", async () => {
        await createWorkflow([{ id: "start", nodeType: MOBILE, config: { key: "scan" } }]);
        const triggers = WorkflowTriggerService.getInstance();
        expect("registerExecutePermission" in triggers).toBe(false);

        // init() without its side effects (event subscription, schedules)
        // must not touch the permission catalogue. Restored explicitly:
        // TestSetup only clears spies between tests.
        const spies = [
            jest.spyOn(EventLogService.getInstance(), "on").mockImplementation(() => undefined),
            jest.spyOn(triggers, "syncScheduledTriggers").mockImplementation(() => undefined),
        ];
        const register = jest.spyOn(PermissionService.getInstance(), "register");
        try {
            triggers.init();
            expect(register).not.toHaveBeenCalled();
        } finally {
            [...spies, register].forEach(spy => spy.mockRestore());
        }
    });

    it("getNodeTypes delivers the icon and color config fields as widget objects", async () => {
        const nodeTypes = await WorkflowResolver.getInstance().getNodeTypes(privilegedUser());
        const mobile = nodeTypes.data.find(descriptor => descriptor.id === MOBILE);
        const icon = mobile?.configurationSchema?.icon?.defaultInputWidget as IFieldWidget | string | undefined;
        const color = mobile?.configurationSchema?.color?.defaultInputWidget as IFieldWidget | string | undefined;
        expect(typeof icon).toBe("object");
        expect(String((icon as IFieldWidget).widgetType)).toBe("FieldWidgetType.67ce1a01b3f4e7a1c0d5e001");
        expect(typeof color).toBe("object");
        expect(String((color as IFieldWidget).widgetType)).toBe("FieldWidgetType.67ce1a01b3f4e7a1c0d5e003");
        // Fields without a widget stay untouched.
        expect(mobile?.configurationSchema?.key?.defaultInputWidget).toBeUndefined();
    });

    it("getNodeTypes delivers input widgets as widget objects too (an app node's prompt input)", async () => {
        const descriptor = {
            id: "workflow/app/test.herp.app/nodes/prompt",
            inputSchema: {
                prompt: { _hid: "workflowNodeField.prompt", type: "field", bundle: "Bundle.x", name: "prompt", label: "Prompt",
                    fieldType: "string", defaultInputWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e020" },
            },
        } as unknown as INodeTypeDescriptor;
        const spy = jest.spyOn(NodeTypeService.getInstance(), "getNodeTypeDescriptors").mockReturnValue([descriptor]);
        try {
            const nodeTypes = await WorkflowResolver.getInstance().getNodeTypes(privilegedUser());
            const prompt = nodeTypes.data[0].inputSchema?.prompt?.defaultInputWidget as IFieldWidget | string | undefined;
            expect(typeof prompt).toBe("object");
            expect(String((prompt as IFieldWidget).widgetType)).toBe("FieldWidgetType.67ce1a01b3f4e7a1c0d5e001");
            expect(nodeTypes.data[0].configurationSchema).toBeUndefined();
        } finally {
            spy.mockRestore();
        }
    });
    // ── Over the real REST stack ───────────────────────────────────────

    it("GET /api/workflows/nodeTypes delivers icon and color as populated widget objects", async () => {
        const { admin } = await installViaRest(app);
        const response = await signedInject(app, admin.key, "GET", "/api/workflows/nodeTypes");
        expect(response.statusCode).toBe(200);
        const body = response.json<IListResponse<INodeTypeDescriptor>>();
        expect(body.length).toBe(body.data.length);
        const mobile = body.data.find(descriptor => descriptor.id === MOBILE);
        const icon = mobile?.configurationSchema?.icon?.defaultInputWidget as IFieldWidget | string | undefined;
        const color = mobile?.configurationSchema?.color?.defaultInputWidget as IFieldWidget | string | undefined;
        expect(typeof icon).toBe("object");
        expect(getHid((icon as IFieldWidget)._hid)).toBe("FieldWidget.67ce1a01b3f4e7a1c0d5e020");
        expect(getHid((icon as IFieldWidget).widgetType)).toBe("FieldWidgetType.67ce1a01b3f4e7a1c0d5e001");
        expect(typeof color).toBe("object");
        expect(getHid((color as IFieldWidget)._hid)).toBe("FieldWidget.67ce1a01b3f4e7a1c0d5e040");
        expect(getHid((color as IFieldWidget).widgetType)).toBe("FieldWidgetType.67ce1a01b3f4e7a1c0d5e003");
    });

    it("GET /api/workflows/mobile-triggers answers { data, length } scoped to the caller's grants", async () => {
        const { admin } = await installViaRest(app);
        const { hid, name } = await createWorkflow([
            { id: "a", nodeType: MOBILE, label: "Scan", config: { key: "scan" } },
            { id: "b", nodeType: MOBILE, label: "Count", config: { key: "count" } },
        ]);
        const broken = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: brokenBundle._hid.toString(),
            name: `mobilebrokenrest${counter++}`,
            label: "Broken",
            nodes: [{ id: "start", nodeType: MOBILE }],
            edges: [],
        } as unknown as IWorkflow, "test");

        async function accountWith(title: string, permissions: RolePermission[]): Promise<IApiKeyPair> {
            const role = await signedInject(app, admin.key, "POST", "/api/content/system/roles", { title, type: "custom", permissions });
            expect(role.statusCode).toBe(200);
            return (await createAccount(title.toLowerCase(), [getHid(role.json<IValues>())], admin.hid)).key;
        }
        const list = async (key: IApiKeyPair): Promise<IListResponse<IMobileTrigger>> => {
            const response = await signedInject(app, key, "GET", "/api/workflows/mobile-triggers");
            expect(response.statusCode).toBe(200);
            return response.json<IListResponse<IMobileTrigger>>();
        };

        expect((await app.inject({ method: "GET", url: "/api/workflows/mobile-triggers" })).statusCode).toBe(401);

        const keyed = await accountWith("Scanner", [
            { label: "Scan", type: "allow", schema: `Workflow__sales__${name}__scan`, actions: ["execute"] },
        ]);
        expect(await list(keyed)).toEqual({
            data: [{ workflow: hid, trigger: "scan", label: "Scan", weight: 0 }],
            length: 1,
        });

        // A grant on every workflow while one bundle is gone: the broken
        // workflow is skipped and the list still answers 200.
        const everything = await accountWith("Runner", [
            { label: "All workflows", type: "allow", schema: "Workflow", actions: ["execute"] },
        ]);
        const bundles = BundleService.getInstance();
        const original = bundles.getBundleById.bind(bundles);
        const spy = jest.spyOn(bundles, "getBundleById").mockImplementation(id =>
            String(id) === broken.bundle.toString() ? undefined as unknown as ReturnType<typeof original> : original(id));
        try {
            const all = await list(everything);
            expect(all.length).toBe(all.data.length);
            expect(all.data.some(card => card.workflow === broken._hid.toString())).toBe(false);
            expect(all.data.filter(card => card.workflow === hid).map(card => card.trigger)).toEqual(["count", "scan"]);
        } finally {
            spy.mockRestore();
        }
    });
});
