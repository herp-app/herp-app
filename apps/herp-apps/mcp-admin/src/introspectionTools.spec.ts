import { describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type HerpConnect from "herp-connect";
import { buildAdminServer } from "./adminServer.js";

/**
 * @file Specs of the introspection tools through a real MCP client, on a fake `rest`: the paths
 * each tool calls, both shapes a list route answers in, the reduced rows, the bundle filter and the
 * paging done in the app, the refusal of an unknown type and of a hid that would change the path,
 * the layout element schemas as one object, the node type rows with the loop flags, and a failed
 * call to herp as readable tool error text.
 */

const BUNDLE_CRM = "Bundle.6afc2d7e25b8bafde4bba8c4";
const BUNDLE_SHOP = "Bundle.6afc2d7f5fa38290669bb0cb";
const ENTITY = "Entity.6afc2d80ff8f7a4cbbf3fc14";

/** Fails like axios: its config holds the key and signature of the call, so it must never be passed on. */
function coreFailure(status: number, data?: unknown) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        config: { headers: { "x-herp-api-key": "made-up-key", "x-herp-signature": "made-up-signature" } },
        response: { status, data },
    });
}

/** A fake connector: answers per path, records every call, fails with the given error when set. */
async function setup(answers: Record<string, unknown> = {}, failure?: Error) {
    const calls: Array<{ path: string; params: unknown }> = [];
    const fake = {
        rest: {
            get: async (path: string, params?: unknown) => {
                calls.push({ path, params });
                if (failure) throw failure;
                if (!Object.hasOwn(answers, path)) throw coreFailure(404, { message: `Route GET:/api${path} not found` });
                return { data: answers[path] };
            },
        },
    } as unknown as HerpConnect;

    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "spec", version: "1.0.0" });
    await Promise.all([buildAdminServer(fake).connect(serverSide), client.connect(clientSide)]);

    const call = async (name: string, args: Record<string, unknown> = {}) => {
        const result = await client.callTool({ name, arguments: args });
        const content = result.content as Array<{ type: string; text: string }>;
        expect(content).toHaveLength(1);
        return { isError: result.isError === true, text: content[0].text };
    };
    /** The parsed answer of a tool that must not fail. */
    const ok = async (name: string, args: Record<string, unknown> = {}) => {
        const result = await call(name, args);
        expect(result).toMatchObject({ isError: false });
        return JSON.parse(result.text) as unknown;
    };
    /** The error text of a tool that must fail. */
    const refused = async (name: string, args: Record<string, unknown> = {}) => {
        const result = await call(name, args);
        expect(result.isError).toBe(true);
        return result.text;
    };
    return { client, calls, ok, refused };
}

const paths = (calls: Array<{ path: string }>) => calls.map((entry) => entry.path);

describe("list_config_types", () => {
    it("lists the allowed types with what can be done with each, without a call to herp", async () => {
        const { ok, calls } = await setup();

        const rows = await ok("list_config_types") as Array<Record<string, unknown>>;

        expect(rows).toHaveLength(16);
        expect(rows).toContainEqual({ type: "entity", hidPrefix: "Entity", schema: true, write: true, delete: false });
        expect(rows).toContainEqual({ type: "menu", hidPrefix: "Menu", schema: true, write: true, delete: true });
        expect(rows).toContainEqual({ type: "field", hidPrefix: "Field", schema: false, write: true, delete: false });
        expect(rows).toContainEqual({ type: "fieldWidgetType", hidPrefix: "FieldWidgetType", schema: false, write: false, delete: false });
        expect(rows.map((row) => row.type)).not.toContain("app");
        expect(calls).toEqual([]);
    });
});

describe("list_config", () => {
    const ROWS = [
        { _hid: ENTITY, name: "customers", label: "Customers", bundle: BUNDLE_CRM, fields: [{ _hid: "Field__string.1" }], _id: "x", tenant: "t" },
        { _hid: "Entity.6afc2d817c44629d611563b1", name: "orders", label: "Orders", bundle: { _hid: BUNDLE_SHOP, name: "shop" } },
        { _hid: "Entity.6afc2d82a305f2686c34a684", name: "invoices", bundle: BUNDLE_CRM },
    ];

    it("reads the list route of the type, with no query", async () => {
        const { ok, calls } = await setup({ "/entities": { data: ROWS, length: 3 } });

        await ok("list_config", { type: "entity" });

        expect(calls).toEqual([{ path: "/entities", params: undefined }]);
    });

    it.each([
        ["assetType", "/asset-types"], ["fieldWidgetType", "/fieldWidgets/types"], ["layoutEmbedded", "/layouts/embedded"],
        ["workflow", "/workflows"], ["field", "/fields"],
    ])("reads %s from %s", async (type, path) => {
        const { ok, calls } = await setup({ [path]: [] });

        await ok("list_config", { type });

        expect(paths(calls)).toEqual([path]);
    });

    it("reduces the rows of a { data, length } answer to hid, name, label and bundle hid", async () => {
        const { ok } = await setup({ "/entities": { data: ROWS, length: 3 } });

        expect(await ok("list_config", { type: "entity" })).toEqual({
            data: [
                { _hid: ENTITY, name: "customers", label: "Customers", bundle: BUNDLE_CRM },
                { _hid: "Entity.6afc2d817c44629d611563b1", name: "orders", label: "Orders", bundle: BUNDLE_SHOP },
                { _hid: "Entity.6afc2d82a305f2686c34a684", name: "invoices", bundle: BUNDLE_CRM },
            ],
            length: 3, limit: 50, skip: 0,
        });
    });

    it("takes a bare array as well", async () => {
        const { ok } = await setup({ "/menus": [{ _hid: "Menu.6afc2d82e86ed92f5d857829", name: "main", label: "Main", bundle: BUNDLE_CRM, items: [1, 2] }] });

        expect(await ok("list_config", { type: "menu" })).toEqual({
            data: [{ _hid: "Menu.6afc2d82e86ed92f5d857829", name: "main", label: "Main", bundle: BUNDLE_CRM }],
            length: 1, limit: 50, skip: 0,
        });
    });

    it("drops rows that are no documents", async () => {
        const { ok } = await setup({ "/menus": [null, "Menu.1", 7, [], { _hid: "Menu.6afc2d82e86ed92f5d857829" }] });

        expect(await ok("list_config", { type: "menu" })).toMatchObject({ data: [{ _hid: "Menu.6afc2d82e86ed92f5d857829" }], length: 1 });
    });

    it("filters by bundle in the app, and length counts the filtered rows", async () => {
        const { ok, calls } = await setup({ "/entities": { data: ROWS, length: 3 } });

        expect(await ok("list_config", { type: "entity", bundle: BUNDLE_SHOP })).toEqual({
            data: [{ _hid: "Entity.6afc2d817c44629d611563b1", name: "orders", label: "Orders", bundle: BUNDLE_SHOP }],
            length: 1, limit: 50, skip: 0,
        });
        expect(calls).toEqual([{ path: "/entities", params: undefined }]);
    });

    it("pages in the app after the filter", async () => {
        const { ok } = await setup({ "/entities": { data: ROWS, length: 3 } });

        expect(await ok("list_config", { type: "entity", bundle: BUNDLE_CRM, limit: 1, skip: 1 })).toEqual({
            data: [{ _hid: "Entity.6afc2d82a305f2686c34a684", name: "invoices", bundle: BUNDLE_CRM }],
            length: 2, limit: 1, skip: 1,
        });
    });

    it("gives 50 rows by default", async () => {
        const many = Array.from({ length: 120 }, (_, index) => ({ _hid: `Form.${index}`, name: `form${index}` }));
        const { ok } = await setup({ "/forms": { data: many, length: 120 } });

        const first = await ok("list_config", { type: "form" }) as { data: Array<{ name: string }>; length: number };
        expect(first.data).toHaveLength(50);
        expect(first.length).toBe(120);

        const last = await ok("list_config", { type: "form", skip: 100 }) as { data: Array<{ name: string }> };
        expect(last.data.map((row) => row.name)).toEqual(many.slice(100).map((row) => row.name));
    });

    it("counts null for bundle, limit and skip as left out", async () => {
        const { ok } = await setup({ "/entities": { data: ROWS, length: 3 } });

        expect(await ok("list_config", { type: "entity", bundle: null, limit: null, skip: null })).toMatchObject({ length: 3, limit: 50, skip: 0 });
    });

    it("refuses an answer that is no list", async () => {
        const { refused } = await setup({ "/entities": { rows: [] } });

        expect(await refused("list_config", { type: "entity" })).toBe("Error: herp answered no list for entity.");
    });

    it.each(["app", "appSettings", "translation", "constructor", "__proto__", "Entity", "entity/schema"])("refuses the type %p without a call", async (type) => {
        const { refused, calls } = await setup({ "/apps": [] });

        expect(await refused("list_config", { type })).toMatch(/^Error: Unknown config type .*Use one of: .*entity/);
        expect(calls).toEqual([]);
    });

    it("gives a core 403 as readable tool error text, without the key or the signature", async () => {
        const { refused } = await setup({}, coreFailure(403, { message: "Not allowed to read Entity", reason: "permission" }));

        const text = await refused("list_config", { type: "entity" });

        expect(text).toBe("Error: herp answered HTTP 403: Not allowed to read Entity (reason: permission)");
        expect(text).not.toContain("made-up");
    });
});

describe("get_config", () => {
    const DOCUMENT = { _hid: ENTITY, name: "customers", label: "Customers", bundle: BUNDLE_CRM, fields: [{ field: "Field__string.6afc2d83edb57e1b62417381", optional: true }] };

    it("reads the document by hid and answers it whole", async () => {
        const { ok, calls } = await setup({ [`/entities/${ENTITY}`]: DOCUMENT });

        expect(await ok("get_config", { type: "entity", hid: ENTITY })).toEqual(DOCUMENT);
        expect(calls).toEqual([{ path: `/entities/${ENTITY}`, params: undefined }]);
    });

    it.each([
        ["field", "Field__string.6afc2d83edb57e1b62417381", "/fields/Field__string.6afc2d83edb57e1b62417381"],
        ["fieldWidgetType", "FieldWidgetType.6af43532ca6cf70b30b86064", "/fieldWidgets/types/FieldWidgetType.6af43532ca6cf70b30b86064"],
        ["layoutEmbedded", "LayoutEmbedded.6af43532ca6cf70b30b86064", "/layouts/embedded/LayoutEmbedded.6af43532ca6cf70b30b86064"],
    ])("reads a %s from its own path", async (type, hid, path) => {
        const { ok, calls } = await setup({ [path]: { _hid: hid } });

        expect(await ok("get_config", { type, hid })).toEqual({ _hid: hid });
        expect(paths(calls)).toEqual([path]);
    });

    it.each([
        `${ENTITY}/schema`, `${ENTITY}?populateLevel=5`, `${ENTITY}/../../apps`, "schema", "Bundle.6afc2d7e25b8bafde4bba8c4",
        "Entity.", "Entity.a.b", "Entity.%2e%2e",
    ])("refuses the hid %p without a call", async (hid) => {
        const { refused, calls } = await setup();

        expect(await refused("get_config", { type: "entity", hid })).toBe('Error: This is no hid of the type entity (it must look like "Entity.<id>").');
        expect(calls).toEqual([]);
    });

    it("names the field hid shape", async () => {
        const { refused } = await setup();

        expect(await refused("get_config", { type: "field", hid: "Field.1" })).toBe('Error: This is no hid of the type field (it must look like "Field__<fieldType>.<id>").');
    });

    it("refuses an unknown type without a call", async () => {
        const { refused, calls } = await setup();

        expect(await refused("get_config", { type: "app", hid: "App.6afc25f94376153374c325e2" })).toMatch(/^Error: Unknown config type "app"/);
        expect(calls).toEqual([]);
    });

    it("gives a core 404 as readable tool error text", async () => {
        const { refused } = await setup();

        expect(await refused("get_config", { type: "entity", hid: ENTITY })).toBe(`Error: herp answered HTTP 404: Route GET:/api/entities/${ENTITY} not found`);
    });
});

describe("get_config_schema", () => {
    it("answers the schema part only, without the filter schema", async () => {
        const { ok, calls } = await setup({ "/entities/schema": { schema: { name: { fieldType: "string" } }, filterSchema: { filters: {} } } });

        expect(await ok("get_config_schema", { type: "entity" })).toEqual({ name: { fieldType: "string" } });
        expect(paths(calls)).toEqual(["/entities/schema"]);
    });

    it.each([["assetType", "/asset-types/schema"], ["workflow", "/workflows/schema"], ["layout", "/layouts/schema"]])("reads the schema of %s from %s", async (type, path) => {
        const { ok, calls } = await setup({ [path]: { schema: { a: 1 } } });

        expect(await ok("get_config_schema", { type })).toEqual({ a: 1 });
        expect(paths(calls)).toEqual([path]);
    });

    it("refuses an answer without a schema part", async () => {
        const { refused } = await setup({ "/entities/schema": { filterSchema: {} } });

        expect(await refused("get_config_schema", { type: "entity" })).toBe("Error: herp answered no schema for entity.");
    });

    it("points a field to the field types, without a call", async () => {
        const { refused, calls } = await setup();

        expect(await refused("get_config_schema", { type: "field" })).toBe("Error: The type field has no schema of its own. Each field type brings its schema: use list_field_types.");
        expect(calls).toEqual([]);
    });

    it("points a field widget to the widget types, without a call", async () => {
        const { refused, calls } = await setup();

        expect(await refused("get_config_schema", { type: "fieldWidget" })).toBe("Error: The type fieldWidget has no schema of its own. Each widget type brings its configuration schema: use list_widget_types.");
        expect(calls).toEqual([]);
    });

    it.each(["fieldWidgetType", "layoutEmbedded"])("says that %s has no schema, without a call", async (type) => {
        const { refused, calls } = await setup();

        expect(await refused("get_config_schema", { type })).toBe(`Error: The type ${type} has no schema, it can only be read.`);
        expect(calls).toEqual([]);
    });

    it("refuses an unknown type without a call", async () => {
        const { refused, calls } = await setup();

        expect(await refused("get_config_schema", { type: "counter" })).toMatch(/^Error: Unknown config type "counter"/);
        expect(calls).toEqual([]);
    });
});

describe("list_field_types and list_widget_types", () => {
    it("answers the field types as herp gives them", async () => {
        const types = [{ fieldType: "string", label: "Text", description: "A text", schema: { multiline: {} } }];
        const { ok, calls } = await setup({ "/fields/types": types });

        expect(await ok("list_field_types")).toEqual(types);
        expect(calls).toEqual([{ path: "/fields/types", params: undefined }]);
    });

    it("answers the rows of the widget types", async () => {
        const types = [{ _hid: "FieldWidgetType.6af43532ca6cf70b30b86064", name: "multipleFieldSelector", multiple: true, configurationSchema: { paths: {} } }];
        const { ok, calls } = await setup({ "/fieldWidgets/types": { data: types, length: 1 } });

        expect(await ok("list_widget_types")).toEqual(types);
        expect(calls).toEqual([{ path: "/fieldWidgets/types", params: undefined }]);
    });

    it("gives a failed call as tool error text", async () => {
        const { refused } = await setup({}, coreFailure(403, { message: "Not allowed" }));

        expect(await refused("list_field_types")).toBe("Error: herp answered HTTP 403: Not allowed");
        expect(await refused("list_widget_types")).toBe("Error: herp answered HTTP 403: Not allowed");
    });
});

describe("get_layout_element_schemas", () => {
    const SCHEMAS = {
        fieldset: { label: { fieldType: "string" } },
        wrapper: { padding: { fieldType: "enumeration" } },
        pageArea: { sticky: { fieldType: "boolean" } },
        slot: { labelPlacement: { fieldType: "enumeration" } },
        sidebarRail: { enabled: { fieldType: "boolean" } },
    };

    it("reads the element schemas route and answers the object as herp gives it", async () => {
        const { ok, calls } = await setup({ "/layouts/element-schemas": SCHEMAS });

        expect(await ok("get_layout_element_schemas")).toEqual(SCHEMAS);
        expect(calls).toEqual([{ path: "/layouts/element-schemas", params: undefined }]);
    });

    it("only reads and takes no input", async () => {
        const { client } = await setup();

        const tool = (await client.listTools()).tools.find((entry) => entry.name === "get_layout_element_schemas");

        expect(tool?.annotations).toEqual({ readOnlyHint: true });
        expect(tool?.inputSchema.properties ?? {}).toEqual({});
    });

    it.each([
        ["a list", [SCHEMAS]],
        ["a text", "nothing"],
        ["null", null],
    ])("refuses %s as answer", async (_what, value) => {
        const { refused } = await setup({ "/layouts/element-schemas": value });

        expect(await refused("get_layout_element_schemas")).toBe("Error: herp answered no layout element schemas.");
    });

    it("gives a failed call as tool error text", async () => {
        const { refused } = await setup({}, coreFailure(403, { message: "Not allowed" }));

        expect(await refused("get_layout_element_schemas")).toBe("Error: herp answered HTTP 403: Not allowed");
    });
});

describe("workflow node types", () => {
    const NODE_TYPES = {
        data: [
            {
                id: "workflow/logic/if", group: "logic", label: "If", description: "Splits by a condition", icon: "call_split",
                branches: ["true", "false"], trigger: false, configurationSchema: { condition: { fieldType: "string" } },
            },
            { id: "workflow/trigger/manual", group: "trigger", subGroup: "Start", label: "Manual", branches: ["out"], trigger: true, inputSchema: {} },
        ],
        length: 2,
    };

    it("lists reduced rows", async () => {
        const { ok, calls } = await setup({ "/workflows/nodeTypes": NODE_TYPES });

        expect(await ok("list_workflow_node_types")).toEqual([
            { id: "workflow/logic/if", group: "logic", label: "If", description: "Splits by a condition", trigger: false },
            { id: "workflow/trigger/manual", group: "trigger", subGroup: "Start", label: "Manual", trigger: true },
        ]);
        expect(calls).toEqual([{ path: "/workflows/nodeTypes", params: undefined }]);
    });

    it("keeps the loop flags of a row and still drops the schemas", async () => {
        const forEach = {
            id: "workflow/logic/forEach", group: "logic", label: "For each", trigger: false, container: true,
            configurationSchema: { list: { fieldType: "string" } }, inputSchema: {}, outputSchema: {},
        };
        const delay = { id: "workflow/logic/delay", group: "logic", label: "Delay", trigger: false, container: false, alwaysSuspends: true, outputSchema: {} };
        const { ok } = await setup({ "/workflows/nodeTypes": [forEach, delay] });

        expect(await ok("list_workflow_node_types")).toEqual([
            { id: "workflow/logic/forEach", group: "logic", label: "For each", trigger: false, container: true },
            { id: "workflow/logic/delay", group: "logic", label: "Delay", trigger: false, container: false, alwaysSuspends: true },
        ]);
    });

    it("gets one node type whole, by its id", async () => {
        const { ok, calls } = await setup({ "/workflows/nodeTypes": NODE_TYPES });

        expect(await ok("get_workflow_node_type", { id: "workflow/logic/if" })).toEqual(NODE_TYPES.data[0]);
        expect(paths(calls)).toEqual(["/workflows/nodeTypes"]);
    });

    it("refuses an id herp does not list", async () => {
        const { refused } = await setup({ "/workflows/nodeTypes": NODE_TYPES });

        expect(await refused("get_workflow_node_type", { id: "workflow/logic/unless" }))
            .toBe('Error: herp knows no workflow node type "workflow/logic/unless". Use list_workflow_node_types.');
    });

    it("gives a failed call as tool error text", async () => {
        const { refused } = await setup({}, coreFailure(403, { message: "Not allowed" }));

        expect(await refused("list_workflow_node_types")).toBe("Error: herp answered HTTP 403: Not allowed");
        expect(await refused("get_workflow_node_type", { id: "workflow/logic/if" })).toBe("Error: herp answered HTTP 403: Not allowed");
    });
});
