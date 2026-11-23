import type { FastifyInstance } from "fastify";
import type { IFieldWidget, IWorkflowMenuTrigger, IWorkflowNode } from "herp-types";
import type { IWorkflow } from "../Workflow.js";
import type { IValues } from "../../fields/BaseCollection.js";
import type { IListResponse } from "../../utils/query/IQuery.js";
import type User from "../../user/User.js";
import type { IApiKeyPair, RolePermission } from "../../../../test/restHarness.js";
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
import WorkflowConfigService from "../WorkflowConfigService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import UserService from "../../user/UserService.js";

/**
 * @file End-to-end tests of the list of menu triggers of an entity (the workflow actions of a
 * record): only triggers whose entity gate names the entity, filtered by the execute chain,
 * disabled workflows left out, label / description / icon fallbacks, groups and weights in the
 * order of the phone's cards, the new card settings of the menu trigger node, and the REST route.
 */

const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const MENU = "workflow/trigger/menu";
const ORDERS = { bundle: "sales", entity: "orders" };

describe("Menu triggers of an entity e2e", () => {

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

    function executor(...schemas: string[]): User {
        return test.createUser(ContentGenerator.users.user(
            schemas.map(schema => ContentGenerator.users.permission(schema, ["execute"])),
        ));
    }

    /** The caller's actions of the given workflows only — the workflows of earlier tests stay registered. */
    async function actionsOf(user: User, workflowHids: string[], entity = ORDERS): Promise<IWorkflowMenuTrigger[]> {
        const list = await WorkflowResolver.getInstance().getMenuTriggers(user, entity);
        expect(list.length).toBe(list.data.length);
        return list.data.filter(action => workflowHids.includes(action.workflow));
    }

    async function createWorkflow(
        triggers: IWorkflowNode[],
        meta: Partial<IWorkflow> = {},
    ): Promise<{ hid: string; name: string }> {
        const name = `menutriggered${counter++}`;
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name,
            label: "Menu triggered",
            ...meta,
            nodes: [
                ...triggers,
                { id: "out", nodeType: "workflow/utility/variables", inputs: { actor: "{{context(trigger:actor)}}" } },
            ],
            edges: triggers.map(trigger => ({ from: trigger.id, to: "out" })),
        } as unknown as IWorkflow, "test");
        return { hid: workflow._hid.toString(), name };
    }

    it("lists only the triggers whose gate names the entity", async () => {
        const { hid } = await createWorkflow([
            { id: "a", nodeType: MENU, label: "Order", config: { key: "order", ...ORDERS } },
            { id: "b", nodeType: MENU, label: "Customer", config: { key: "customer", bundle: "sales", entity: "customers" } },
            { id: "c", nodeType: MENU, label: "Any record", config: { key: "any" } },
            { id: "d", nodeType: MENU, label: "Bundle only", config: { key: "bundle", bundle: "sales" } },
            { id: "e", nodeType: MENU, label: "Entity only", config: { key: "entity", entity: " orders " } },
            { id: "f", nodeType: MENU, label: "Other bundle", config: { key: "foreign", bundle: "stock", entity: "orders" } },
        ]);
        const user = privilegedUser();

        // The gate names the entity; a gate without a bundle takes the entity of any bundle.
        expect((await actionsOf(user, [hid])).map(action => action.trigger)).toEqual(["entity", "order"]);
        expect((await actionsOf(user, [hid], { bundle: "sales", entity: "customers" })).map(action => action.trigger)).toEqual(["customer"]);
        expect((await actionsOf(user, [hid], { bundle: "stock", entity: "orders" })).map(action => action.trigger)).toEqual(["entity", "foreign"]);
        // Without an entity there is nothing to list: a trigger that takes any record is no action of a record.
        expect(await WorkflowResolver.getInstance().getMenuTriggers(user, { bundle: "sales", entity: "" })).toEqual({ data: [], length: 0 });
    });

    it("lists only the triggers the execute chain grants, and what it lists can be started", async () => {
        const { hid, name } = await createWorkflow([
            { id: "a", nodeType: MENU, config: { key: "offer", ...ORDERS } },
            { id: "b", nodeType: MENU, config: { key: "mail", ...ORDERS } },
        ]);

        expect(await actionsOf(executor("Workflow__sales__other"), [hid])).toEqual([]);
        expect((await actionsOf(executor(`Workflow__sales__${name}`), [hid])).map(action => action.trigger).sort()).toEqual(["mail", "offer"]);

        const scoped = executor(`Workflow__sales__${name}__offer`);
        const keyed = await actionsOf(scoped, [hid]);
        expect(keyed.map(action => action.trigger)).toEqual(["offer"]);
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(scoped);
        // A gated trigger starts for a record of its entity.
        const started = await WorkflowResolver.getInstance().triggerWorkflow(
            keyed[0].workflow, undefined, scoped, undefined, keyed[0].trigger,
            { source: "menu", contentId: "Content__sales__orders.6b03a00000000000000000a1" },
        );
        expect(started.jobId).toBeTruthy();
    });

    it("leaves disabled workflows out", async () => {
        const active = await createWorkflow([{ id: "start", nodeType: MENU, config: ORDERS }], { label: "Active" });
        const disabled = await createWorkflow([{ id: "start", nodeType: MENU, config: ORDERS }], { label: "Disabled", disabled: true });
        const actions = await actionsOf(privilegedUser(), [active.hid, disabled.hid]);
        expect(actions.map(action => action.workflow)).toEqual([active.hid]);
        // The workflow's only menu trigger has no key.
        expect(actions[0]).not.toHaveProperty("trigger");
    });

    it("falls back to the workflow's label, description and icon", async () => {
        const { hid } = await createWorkflow([
            { id: "a", nodeType: MENU, config: { key: "plain", ...ORDERS } },
            { id: "b", nodeType: MENU, label: "Create offer", config: { key: "offer", ...ORDERS, description: "Own text", icon: "picture_as_pdf", group: "  Offer  ", weight: 2 } },
            { id: "c", nodeType: MENU, label: "Blank group", config: { key: "blank", ...ORDERS, group: "   " } },
        ], { label: "Inquiry", description: "Workflow text", icon: "bolt" });

        const actions = await actionsOf(privilegedUser(), [hid]);
        expect(actions.find(action => action.trigger === "plain")).toEqual({
            workflow: hid, trigger: "plain", label: "Inquiry", description: "Workflow text", icon: "bolt", weight: 0,
        });
        expect(actions.find(action => action.trigger === "offer")).toEqual({
            workflow: hid, trigger: "offer", label: "Create offer", description: "Own text", icon: "picture_as_pdf", group: "Offer", weight: 2,
        });
        expect(actions.find(action => action.trigger === "blank")).not.toHaveProperty("group");
    });

    it("orders like the phone's cards: ungrouped first, groups by their lowest weight, then by weight and label", async () => {
        const { hid } = await createWorkflow([
            { id: "a", nodeType: MENU, label: "Alpha", config: { key: "a", ...ORDERS, group: "Office", weight: 5 } },
            { id: "b", nodeType: MENU, label: "Beta", config: { key: "b", ...ORDERS, group: "Office", weight: 1 } },
            { id: "c", nodeType: MENU, label: "Count", config: { key: "c", ...ORDERS, group: "Warehouse", weight: -2 } },
            { id: "d", nodeType: MENU, label: "Delta", config: { key: "d", ...ORDERS, group: "Warehouse" } },
            { id: "e", nodeType: MENU, label: "Echo", config: { key: "e", ...ORDERS, weight: 3 } },
            { id: "f", nodeType: MENU, label: "Foxtrot", config: { key: "f", ...ORDERS } },
            { id: "g", nodeType: MENU, label: "Golf", config: { key: "g", ...ORDERS, weight: "high" } },
        ], { label: "Weighted" });

        const actions = await actionsOf(privilegedUser(), [hid]);
        expect(actions.map(action => [action.group ?? "", action.label, action.weight])).toEqual([
            ["", "Foxtrot", 0],
            ["", "Golf", 0],
            ["", "Echo", 3],
            ["Warehouse", "Count", -2],
            ["Warehouse", "Delta", 0],
            ["Office", "Beta", 1],
            ["Office", "Alpha", 5],
        ]);
    });

    it("the menu trigger node offers description, icon, group and weight, the icon with its picker", async () => {
        const types = await WorkflowResolver.getInstance().getNodeTypes(privilegedUser());
        const schema = types.data.find(type => type.id === MENU)?.configurationSchema as Record<string, { defaultInputWidget?: unknown }> | undefined;
        expect(Object.keys(schema ?? {})).toEqual(["key", "bundle", "entity", "once", "description", "icon", "group", "weight"]);
        const icon = schema?.icon.defaultInputWidget;
        expect(typeof icon).toBe("object");
        expect(getHid((icon as IFieldWidget)._hid)).toBe("FieldWidget.67ce1a01b3f4e7a1c0d5e020");
    });

    it("GET /api/workflows/menu-triggers answers { data, length } scoped to the entity and the caller's grants", async () => {
        const { admin } = await installViaRest(app);
        const { hid, name } = await createWorkflow([
            { id: "a", nodeType: MENU, label: "Offer", config: { key: "offer", ...ORDERS } },
            { id: "b", nodeType: MENU, label: "Mail", config: { key: "mail", ...ORDERS } },
            { id: "c", nodeType: MENU, label: "Customer", config: { key: "customer", bundle: "sales", entity: "customers" } },
        ]);

        async function accountWith(title: string, permissions: RolePermission[]): Promise<IApiKeyPair> {
            const role = await signedInject(app, admin.key, "POST", "/api/content/system/roles", { title, type: "custom", permissions });
            expect(role.statusCode).toBe(200);
            return (await createAccount(title.toLowerCase(), [getHid(role.json<IValues>())], admin.hid)).key;
        }
        const url = "/api/workflows/menu-triggers?bundle=sales&entity=orders";

        expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);

        const keyed = await accountWith("Offerer", [
            { label: "Offer", type: "allow", schema: `Workflow__sales__${name}__offer`, actions: ["execute"] },
        ]);
        const scoped = await signedInject(app, keyed, "GET", url);
        expect(scoped.statusCode).toBe(200);
        expect(scoped.json<IListResponse<IWorkflowMenuTrigger>>()).toEqual({
            data: [{ workflow: hid, trigger: "offer", label: "Offer", weight: 0 }],
            length: 1,
        });

        const everything = await accountWith("Runner", [
            { label: "All workflows", type: "allow", schema: "Workflow", actions: ["execute"] },
        ]);
        const all = (await signedInject(app, everything, "GET", url)).json<IListResponse<IWorkflowMenuTrigger>>();
        expect(all.data.filter(action => action.workflow === hid).map(action => action.trigger)).toEqual(["mail", "offer"]);

        // The entity is asked for: without it the route refuses.
        expect((await signedInject(app, everything, "GET", "/api/workflows/menu-triggers?bundle=sales")).statusCode).toBe(400);
    });
});
