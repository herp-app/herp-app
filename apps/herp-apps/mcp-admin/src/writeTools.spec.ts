import { describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type HerpConnect from "herp-connect";
import { buildAdminServer } from "./adminServer.js";
import { CONFIG_CATALOG } from "./configCatalog.js";

/**
 * @file Specs of the write tools through a real MCP client, on a fake `rest`: the method and path
 * each tool calls, the refusal of a type without the route, of a bad name, of a reserved key and of
 * a migration decision, the two guards that keep stored values (no field leaves an entity, no field
 * changes its type), the reduced answer, and a failed call to herp as readable tool error text.
 * An entity update with `fields` must send the full map (a stored key left out is refused), and a
 * field that is new in the entity is read and must sit under its own name; a stored link under
 * another key stays allowed, an unreadable new field is not written. An entity is created without
 * fields: a create with a key other than a system field key is refused without a call.
 * Also the guards herp itself does not have: an update never renames a document or moves it to
 * another bundle, an entity whose stored fields cannot be read is not written, and a bundle is only
 * deleted when no document and no installed app names it. The update description names the merge
 * of a field document, where a sent list replaces the stored one, and the full fields map of an
 * entity with a new field under its own name; the create description says to create an entity
 * without fields and add them by update.
 */

const BUNDLE = "Bundle.6afc2787ade6927081bf602e";
const ENTITY = "Entity.6afc2788054c1400cb1e4210";
const FIELD_NAME = "Field__string.6afc2789184b2107526ada96";
const FIELD_EMAIL = "Field__string.6afc278954553253143ab254";
const FIELD_AGE = "Field__number.6afc278a0e21d0486cdfd596";
const MENU = "Menu.6afc278a90205047fa6c253c";
const VIEW = "View.6afc278b14318a6aa2b31ed6";
const OTHER_BUNDLE = "Bundle.6afc2e471503362c3418dec9";
const APP = "App.6afc2e4726857d05c5d819d5";

interface ICall {
    method: "get" | "post" | "put" | "delete";
    path: string;
    body?: unknown;
    options?: unknown;
}

/** Fails like axios: its config holds the key and signature of the call, so it must never be passed on. */
function coreFailure(status: number, data?: unknown) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        config: { headers: { "x-herp-api-key": "made-up-key", "x-herp-signature": "made-up-signature" } },
        response: { status, data },
    });
}

/**
 * A fake connector. A GET answers per path. A write answers `saved`, or the sent body with a hid
 * and some more keys, as the core answers the whole document. `failure` fails every write.
 */
async function setup(stored: Record<string, unknown> = {}, saved?: unknown, failure?: Error) {
    const calls: ICall[] = [];
    const written = (body: unknown) => saved ?? { _hid: MENU, ...(body as Record<string, unknown>), bundle: BUNDLE, tenant: "t" };
    const fake = {
        rest: {
            get: async (path: string, _params?: unknown, options?: unknown) => {
                calls.push({ method: "get", path, options });
                if (!Object.hasOwn(stored, path)) throw coreFailure(404, { message: `Route GET:/api${path} not found` });
                return { data: stored[path] };
            },
            post: async (path: string, body: unknown) => {
                calls.push({ method: "post", path, body });
                if (failure) throw failure;
                return { data: written(body) };
            },
            put: async (path: string, body: unknown) => {
                calls.push({ method: "put", path, body });
                if (failure) throw failure;
                return { data: written(body) };
            },
            delete: async (path: string) => {
                calls.push({ method: "delete", path });
                if (failure) throw failure;
                return { data: { success: true } };
            },
        },
    } as unknown as HerpConnect;

    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "spec", version: "1.0.0" });
    await Promise.all([buildAdminServer(fake).connect(serverSide), client.connect(clientSide)]);

    const call = async (name: string, args: Record<string, unknown>) => {
        const result = await client.callTool({ name, arguments: args });
        const content = result.content as Array<{ type: string; text: string }>;
        expect(content).toHaveLength(1);
        return { isError: result.isError === true, text: content[0].text };
    };
    /** The parsed answer of a tool that must not fail. */
    const ok = async (name: string, args: Record<string, unknown>) => {
        const result = await call(name, args);
        expect(result).toMatchObject({ isError: false });
        return JSON.parse(result.text) as unknown;
    };
    /** The error text of a tool that must fail. */
    const refused = async (name: string, args: Record<string, unknown>) => {
        const result = await call(name, args);
        expect(result.isError).toBe(true);
        return result.text;
    };
    const writes = () => calls.filter((entry) => entry.method !== "get");
    return { client, calls, writes, ok, refused };
}

/** The stored entity of the guard cases: two own fields and one system field. */
const STORED_ENTITY = {
    _hid: ENTITY, name: "customers", label: "Customers", bundle: BUNDLE,
    fields: { name: FIELD_NAME, email: FIELD_EMAIL, createdAt: "Field__date.6afc278c892fe6a8383f4a69" },
};
const ENTITY_PATH = `/entities/${ENTITY}`;
const AGE_PATH = `/fields/${FIELD_AGE}`;
/** The stored field "age", the field the guard cases add. */
const STORED_AGE = { _hid: FIELD_AGE, name: "age", label: "Age", fieldType: "number", bundle: BUNDLE };
/** The full fields map of STORED_ENTITY without its system field. */
const FULL_FIELDS = { name: FIELD_NAME, email: FIELD_EMAIL };

describe("the write tools in the tool list", () => {
    it("marks create and update as writing and only delete as destructive", async () => {
        const { client } = await setup();

        const tools = (await client.listTools()).tools;
        const annotationsOf = (name: string) => tools.find((tool) => tool.name === name)?.annotations;

        expect(annotationsOf("create_config")).toEqual({ readOnlyHint: false, destructiveHint: false });
        expect(annotationsOf("update_config")).toEqual({ readOnlyHint: false, idempotentHint: true });
        expect(annotationsOf("delete_config")).toEqual({ readOnlyHint: false, destructiveHint: true });
    });

    it("says in the update description that a field document takes a sent list whole", async () => {
        const { client } = await setup();

        const description = (await client.listTools()).tools.find((tool) => tool.name === "update_config")?.description ?? "";

        expect(description).toMatch(/In a field document a sent list replaces the stored list whole/);
    });

    it("says in the update description that an entity takes the full fields map and a new field under its name", async () => {
        const { client } = await setup();

        const description = (await client.listTools()).tools.find((tool) => tool.name === "update_config")?.description ?? "";

        expect(description).toMatch(/An entity's fields is sent as the full map: every stored key with its _hid/);
        expect(description).toMatch(/a new field under a key equal to its own name/);
    });

    it("says in the create description that an entity is created without fields and gets them by update", async () => {
        const { client } = await setup();

        const description = (await client.listTools()).tools.find((tool) => tool.name === "create_config")?.description ?? "";

        expect(description).toMatch(/Create an entity without fields, then add them with update_config/);
        expect(description).not.toMatch(/An entity takes a field under a key equal to its own name/);
    });
});

describe("create_config", () => {
    it.each([
        ["menu", "/menus"], ["entity", "/entities"], ["field", "/fields"], ["assetType", "/asset-types"],
        ["fieldWidget", "/fieldWidgets"], ["workflow", "/workflows"], ["layout", "/layouts"],
    ])("posts a %s to %s with the values as they are", async (type, path) => {
        const { ok, calls } = await setup();
        const values = { name: "main_menu-1", label: "Main", bundle: BUNDLE, items: [{ label: "A" }] };

        await ok("create_config", { type, values });

        expect(calls).toEqual([{ method: "post", path, body: values }]);
    });

    it("answers the saved document reduced to hid, name and label", async () => {
        const { ok } = await setup();

        expect(await ok("create_config", { type: "menu", values: { name: "main", label: "Main", items: [] } }))
            .toEqual({ _hid: MENU, name: "main", label: "Main" });
    });

    it.each(["fieldWidgetType", "layoutEmbedded"])("refuses %s, it can only be read", async (type) => {
        const { refused, calls } = await setup();

        expect(await refused("create_config", { type, values: { name: "x" } })).toBe(`Error: The type ${type} can only be read.`);
        expect(calls).toEqual([]);
    });

    it.each(["app", "translation", "constructor", "__proto__"])("refuses the unknown type %s", async (type) => {
        const { refused, calls } = await setup();

        expect(await refused("create_config", { type, values: { name: "x" } })).toContain("Unknown config type");
        expect(calls).toEqual([]);
    });

    it.each(["my menu", "a/b", "../x", ".hidden", "ä", ""])("refuses the name %j without a call", async (name) => {
        const { refused, calls } = await setup();

        expect(await refused("create_config", { type: "menu", values: { name, label: "x" } }))
            .toBe(`Error: The name ${JSON.stringify(name)} is no config name: it may hold letters, digits, "_" and "-" only.`);
        expect(calls).toEqual([]);
    });

    it.each([[7], [null], [["a"]], [{ a: 1 }]])("refuses a name that is no text (%j)", async (name) => {
        const { refused, calls } = await setup();

        expect(await refused("create_config", { type: "menu", values: { name } })).toContain("is no config name");
        expect(calls).toEqual([]);
    });

    it("refuses a migration decision", async () => {
        const { refused, calls } = await setup();

        const text = await refused("create_config", { type: "entity", values: { name: "x", __migration: [{ kind: "remove", field: "a" }] } });

        expect(text).toContain("__migration");
        expect(calls).toEqual([]);
    });

    it.each(["constructor", "prototype", "toString", "hasOwnProperty"])("refuses the reserved key %s", async (key) => {
        const { refused, calls } = await setup();

        expect(await refused("create_config", { type: "menu", values: { name: "x", [key]: 1 } }))
            .toBe(`Error: The key "${key}" is a reserved name and cannot be sent.`);
        expect(calls).toEqual([]);
    });

    it("never passes a __proto__ key on to herp", async () => {
        const { client, writes } = await setup();

        await client.callTool({ name: "create_config", arguments: { type: "menu", values: JSON.parse('{"name":"x","__proto__":{"label":"y"}}') } });

        for (const write of writes()) {
            expect(Object.keys(write.body as object)).toEqual(["name"]);
            expect((write.body as { label?: unknown }).label).toBeUndefined();
        }
    });

    it("refuses a hid, herp makes it", async () => {
        const { refused, calls } = await setup();

        expect(await refused("create_config", { type: "menu", values: { _hid: MENU, name: "x" } })).toContain("_hid");
        expect(calls).toEqual([]);
    });

    it.each(["a b", "../x", "constructor"])("refuses the field key %j of a new entity", async (key) => {
        const { refused, calls } = await setup();

        expect(await refused("create_config", { type: "entity", values: { name: "customers", fields: { [key]: FIELD_NAME } } }))
            .toContain(`field key ${JSON.stringify(key)}`);
        expect(calls).toEqual([]);
    });

    it("gives herp's validation text as the tool error", async () => {
        const failure = coreFailure(400, { message: "ValidationError: label is required (path: label)", errorText: "label is required", path: "label" });
        const { refused } = await setup({}, undefined, failure);

        const text = await refused("create_config", { type: "menu", values: { name: "main" } });

        expect(text).toContain("herp answered HTTP 400");
        expect(text).toContain("label is required");
        expect(text).not.toContain("made-up");
    });
});

describe("create_config on an entity", () => {
    it("refuses fields with a key that is no system field, names the keys, tells to add them by update, and makes no call", async () => {
        const { refused, calls } = await setup();

        const text = await refused("create_config", { type: "entity", values: { name: "customers", fields: { name: FIELD_NAME, age: FIELD_AGE, createdAt: "Field__date.6afc278c892fe6a8383f4a69" } } });

        expect(text).toContain('"name", "age"');
        expect(text).not.toContain("createdAt");
        expect(text).toContain("Create the entity without fields, then add them with update_config");
        expect(text).toContain("full map");
        expect(text).toContain("under its own name");
        expect(calls).toEqual([]);
    });

    it.each([[null], ["x"], [{ a: 1 }], [{ _hid: FIELD_AGE }]])("refuses a field %j under a key that is no system field without a call", async (field) => {
        const { refused, calls } = await setup();

        expect(await refused("create_config", { type: "entity", values: { name: "customers", fields: { age: field } } }))
            .toContain("Create the entity without fields");
        expect(calls).toEqual([]);
    });

    it("posts an entity whose fields hold only system field keys, without a field read", async () => {
        const { ok, calls } = await setup();
        const values = { name: "customers", fields: { createdAt: "Field__date.6afc278c892fe6a8383f4a69" } };

        await ok("create_config", { type: "entity", values });

        expect(calls).toEqual([{ method: "post", path: "/entities", body: values }]);
    });

    it("posts an entity without fields", async () => {
        const { ok, calls } = await setup();
        const values = { name: "customers", label: "Customers", bundle: BUNDLE };

        await ok("create_config", { type: "entity", values });

        expect(calls).toEqual([{ method: "post", path: "/entities", body: values }]);
    });
});

describe("update_config", () => {
    it.each([
        ["menu", MENU, `/menus/${MENU}`], ["view", VIEW, `/views/${VIEW}`], ["field", FIELD_NAME, `/fields/${FIELD_NAME}`],
    ])("puts a %s to its path with only the sent keys", async (type, hid, path) => {
        const { ok, calls } = await setup();

        await ok("update_config", { type, hid, values: { label: "New" } });

        expect(calls).toEqual([{ method: "put", path, body: { label: "New" } }]);
    });

    it("answers the saved document reduced to hid, name and label", async () => {
        const { ok } = await setup({}, { _hid: VIEW, name: "list", label: "New", columns: [1, 2], bundle: BUNDLE });

        expect(await ok("update_config", { type: "view", hid: VIEW, values: { label: "New" } })).toEqual({ _hid: VIEW, name: "list", label: "New" });
    });

    it("keeps null, it clears a key", async () => {
        const { ok, calls } = await setup();

        await ok("update_config", { type: "menu", hid: MENU, values: { description: null } });

        expect(calls[0].body).toEqual({ description: null });
    });

    it("refuses an update that sets nothing", async () => {
        const { refused, calls } = await setup();

        expect(await refused("update_config", { type: "menu", hid: MENU, values: {} })).toContain("sets nothing");
        expect(calls).toEqual([]);
    });

    it.each(["fieldWidgetType", "layoutEmbedded"])("refuses %s, it can only be read", async (type) => {
        const { refused, calls } = await setup();

        expect(await refused("update_config", { type, hid: "FieldWidgetType.6afc278c892fe6a8383f4a69", values: { label: "x" } }))
            .toBe(`Error: The type ${type} can only be read.`);
        expect(calls).toEqual([]);
    });

    it.each([
        ["a hid of another type", VIEW], ["a path suffix", `${MENU}/schema`], ["a query", `${MENU}?x=1`], ["a parent path", "Menu.../entities"],
    ])("refuses %s as the hid", async (_what, hid) => {
        const { refused, calls } = await setup();

        expect(await refused("update_config", { type: "menu", hid, values: { label: "x" } })).toContain("no hid of the type menu");
        expect(calls).toEqual([]);
    });

    it("refuses a bad name, a migration decision and a reserved key without a call", async () => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        expect(await refused("update_config", { type: "menu", hid: MENU, values: { name: "a b" } })).toContain("is no config name");
        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { label: "x", __migration: [] } })).toContain("__migration");
        expect(await refused("update_config", { type: "menu", hid: MENU, values: { constructor: 1 } })).toContain("reserved name");
        expect(calls).toEqual([]);
    });

    it("refuses a hid in the values that is not the document's", async () => {
        const { refused, ok, calls } = await setup();

        expect(await refused("update_config", { type: "menu", hid: MENU, values: { _hid: "Menu.6afc278c892fe6a8383f4a69", label: "x" } })).toContain("_hid");
        expect(calls).toEqual([]);

        await ok("update_config", { type: "menu", hid: MENU, values: { _hid: MENU, label: "x" } });
    });

    it("gives herp's refusal as the tool error", async () => {
        const { refused } = await setup({}, undefined, coreFailure(403, { message: "Forbidden", reason: "no-permission" }));

        const text = await refused("update_config", { type: "menu", hid: MENU, values: { label: "x" } });

        expect(text).toContain("herp answered HTTP 403");
        expect(text).toContain("no-permission");
    });
});

describe("update_config on an entity", () => {
    it("updates without a read when fields is not sent", async () => {
        const { ok, calls } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        await ok("update_config", { type: "entity", hid: ENTITY, values: { label: "Clients" } });

        expect(calls).toEqual([{ method: "put", path: ENTITY_PATH, body: { label: "Clients" } }]);
    });

    it("reads the entity and the new field fresh, then puts an update that adds the field under its name", async () => {
        const { ok, calls } = await setup({ [ENTITY_PATH]: STORED_ENTITY, [AGE_PATH]: STORED_AGE });
        const fields = { ...FULL_FIELDS, age: FIELD_AGE };

        await ok("update_config", { type: "entity", hid: ENTITY, values: { fields } });

        expect(calls).toEqual([
            { method: "get", path: ENTITY_PATH, options: { cache: false } },
            { method: "get", path: AGE_PATH, options: { cache: false } },
            { method: "put", path: ENTITY_PATH, body: { fields } },
        ]);
    });

    it("puts the full map without a field read when no field is new", async () => {
        const { ok, calls } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        await ok("update_config", { type: "entity", hid: ENTITY, values: { fields: FULL_FIELDS, label: "Clients" } });

        expect(calls).toEqual([
            { method: "get", path: ENTITY_PATH, options: { cache: false } },
            { method: "put", path: ENTITY_PATH, body: { fields: FULL_FIELDS, label: "Clients" } },
        ]);
    });

    it("keeps a stored key that differs from the field's name: the link is not new", async () => {
        const stored = { ...STORED_ENTITY, fields: { ...STORED_ENTITY.fields, years: FIELD_AGE } };
        const { ok, calls } = await setup({ [ENTITY_PATH]: stored, [AGE_PATH]: STORED_AGE });
        const fields = { ...FULL_FIELDS, years: FIELD_AGE };

        await ok("update_config", { type: "entity", hid: ENTITY, values: { fields } });

        expect(calls).toEqual([
            { method: "get", path: ENTITY_PATH, options: { cache: false } },
            { method: "put", path: ENTITY_PATH, body: { fields } },
        ]);
    });

    it("passes when the system fields are left out", async () => {
        const { ok, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        await ok("update_config", { type: "entity", hid: ENTITY, values: { fields: { name: FIELD_NAME, email: FIELD_EMAIL } } });

        expect(writes()).toHaveLength(1);
    });

    it("takes populated fields on both sides", async () => {
        const stored = { ...STORED_ENTITY, fields: { name: { _hid: FIELD_NAME, name: "name" }, email: { _hid: FIELD_EMAIL } } };
        const { ok, writes } = await setup({ [ENTITY_PATH]: stored });

        await ok("update_config", { type: "entity", hid: ENTITY, values: { fields: { name: FIELD_NAME, email: { _hid: FIELD_EMAIL, label: "E-Mail" } } } });

        expect(writes()).toHaveLength(1);
    });

    it("refuses fields that leave stored keys out, names them, and makes no PUT: herp takes every key that is not sent out", async () => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY, [AGE_PATH]: STORED_AGE });

        const text = await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { email: FIELD_EMAIL, age: FIELD_AGE } } });

        expect(text).toContain(`name (${FIELD_NAME})`);
        expect(text).not.toContain(FIELD_EMAIL);
        expect(text).not.toContain("createdAt");
        expect(text).toContain("Send the full fields map, every stored key with its hid");
        expect(text).toContain("in herp");
        expect(writes()).toEqual([]);
    });

    it("names every stored key that is left out", async () => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY, [AGE_PATH]: STORED_AGE });

        const text = await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { age: FIELD_AGE } } });

        expect(text).toContain(`name (${FIELD_NAME})`);
        expect(text).toContain(`email (${FIELD_EMAIL})`);
        expect(writes()).toEqual([]);
    });

    it("refuses a new field under a key that is not its name, names the name to use, and makes no PUT", async () => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY, [AGE_PATH]: STORED_AGE });

        const text = await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { ...FULL_FIELDS, years: FIELD_AGE } } });

        expect(text).toContain(FIELD_AGE);
        expect(text).toContain('"years"');
        expect(text).toContain('under the key "age"');
        expect(writes()).toEqual([]);
    });

    it.each([
        ["cannot be read", {}, "herp answered HTTP 404"],
        ["comes without a name", { [AGE_PATH]: { _hid: FIELD_AGE, fieldType: "number" } }, "could not be checked"],
    ])("makes no PUT when the new field %s", async (_what, storedField, reason) => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY, ...storedField });

        const text = await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { ...FULL_FIELDS, age: FIELD_AGE } } });

        expect(text).toContain(FIELD_AGE);
        expect(text).toContain(reason);
        expect(text).toContain("nothing was changed");
        expect(writes()).toEqual([]);
    });

    it("refuses a new field that is given by no field hid, before any field read", async () => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { ...FULL_FIELDS, age: "Menu.6afc278a90205047fa6c253c" } } }))
            .toContain('The field key "age"');
        expect(calls).toEqual([{ method: "get", path: ENTITY_PATH, options: { cache: false } }]);
    });

    it("refuses a field key sent as null, names the field, and makes no PUT", async () => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        const text = await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { email: null } } });

        expect(text).toContain("email");
        expect(text).toContain(FIELD_EMAIL);
        expect(text).not.toContain(FIELD_NAME);
        expect(text).toContain("stored values");
        expect(text).toContain("null");
        expect(writes()).toEqual([]);
    });

    it("names every field that would disappear", async () => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        const text = await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { name: null, email: null, age: FIELD_AGE } } });

        expect(text).toContain(FIELD_NAME);
        expect(text).toContain(FIELD_EMAIL);
        expect(text).not.toContain("createdAt");
        expect(writes()).toEqual([]);
    });

    it("refuses a system field sent as null too", async () => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { createdAt: null } } })).toContain("createdAt");
        expect(writes()).toEqual([]);
    });

    it("refuses a field moved to another key or swapped under its key", async () => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { name: FIELD_NAME, mail: FIELD_EMAIL } } })).toContain('under the key "email"');
        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { mail: FIELD_EMAIL, email: null } } })).toContain("email");
        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { name: FIELD_NAME, email: FIELD_AGE } } })).toContain("email");
        expect(writes()).toEqual([]);
    });

    it.each([[null], ["x"], [[FIELD_NAME, FIELD_EMAIL]]])("refuses fields that are no map (%j)", async (fields) => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields } })).toContain("fields must be a map");
        expect(calls).toEqual([]);
    });

    it("refuses a bad field key before the read", async () => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { name: FIELD_NAME, email: FIELD_EMAIL, "a b": FIELD_AGE } } }))
            .toContain('field key "a b"');
        expect(calls).toEqual([]);
    });

    it("makes no PUT when the entity cannot be read", async () => {
        const { refused, writes } = await setup();

        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { name: FIELD_NAME } } })).toContain("herp answered HTTP 404");
        expect(writes()).toEqual([]);
    });

    it("makes no PUT when the read gives no entity with a fields map", async () => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: { _hid: ENTITY, fields: [FIELD_NAME] } });

        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { name: FIELD_NAME } } })).toContain("could not be checked");
        expect(writes()).toEqual([]);
    });

    it.each([
        ["without fields", { _hid: ENTITY, name: "customers" }],
        ["with fields null", { _hid: ENTITY, name: "customers", fields: null }],
    ])("makes no PUT when the stored entity comes %s: a real entity always has its system fields", async (_what, stored) => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: stored });

        expect(await refused("update_config", { type: "entity", hid: ENTITY, values: { fields: { name: FIELD_NAME } } })).toContain("could not be checked");
        expect(writes()).toEqual([]);
    });
});

describe("update_config never renames or moves a document", () => {
    const MENU_PATH = `/menus/${MENU}`;
    const BUNDLE_PATH = `/bundles/${BUNDLE}`;
    const FIELD_PATH = `/fields/${FIELD_NAME}`;

    it.each([
        ["bundle", BUNDLE, BUNDLE_PATH, { _hid: BUNDLE, name: "sales", label: "Sales" }],
        ["entity", ENTITY, ENTITY_PATH, STORED_ENTITY],
        ["menu", MENU, MENU_PATH, { _hid: MENU, name: "main", bundle: BUNDLE }],
        ["field", FIELD_NAME, FIELD_PATH, { _hid: FIELD_NAME, name: "name", fieldType: "string", bundle: BUNDLE }],
    ])("refuses another name for a %s after a fresh read, and makes no PUT", async (type, hid, path, stored) => {
        const { refused, calls, writes } = await setup({ [path]: stored });

        const text = await refused("update_config", { type, hid, values: { name: "renamed", label: "x" } });

        expect(text).toContain(`"${stored.name}"`);
        expect(text).toContain('"renamed"');
        expect(text).toContain("admin");
        expect(calls).toEqual([{ method: "get", path, options: { cache: false } }]);
        expect(writes()).toEqual([]);
    });

    it("passes the unchanged name", async () => {
        const { ok, calls } = await setup({ [MENU_PATH]: { _hid: MENU, name: "main", bundle: BUNDLE } });

        await ok("update_config", { type: "menu", hid: MENU, values: { name: "main", label: "Main" } });

        expect(calls).toEqual([
            { method: "get", path: MENU_PATH, options: { cache: false } },
            { method: "put", path: MENU_PATH, body: { name: "main", label: "Main" } },
        ]);
    });

    it.each([
        ["a hid", OTHER_BUNDLE],
        ["a populated bundle", { _hid: OTHER_BUNDLE, name: "shop" }],
    ])("refuses another bundle, given as %s, and makes no PUT", async (_what, bundle) => {
        const { refused, writes } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        const text = await refused("update_config", { type: "entity", hid: ENTITY, values: { bundle } });

        expect(text).toContain(BUNDLE);
        expect(text).toContain(OTHER_BUNDLE);
        expect(writes()).toEqual([]);
    });

    it("passes the unchanged bundle, also when herp answers it populated", async () => {
        const { ok, writes } = await setup({ [ENTITY_PATH]: { ...STORED_ENTITY, bundle: { _hid: BUNDLE, name: "sales" } } });

        await ok("update_config", { type: "entity", hid: ENTITY, values: { bundle: BUNDLE, label: "Clients" } });

        expect(writes()).toEqual([{ method: "put", path: ENTITY_PATH, body: { bundle: BUNDLE, label: "Clients" } }]);
    });

    it("reads the stored document once for all guards", async () => {
        const { ok, calls } = await setup({ [ENTITY_PATH]: STORED_ENTITY });

        await ok("update_config", { type: "entity", hid: ENTITY, values: { name: "customers", bundle: BUNDLE, fields: FULL_FIELDS } });

        expect(calls.map((entry) => entry.method)).toEqual(["get", "put"]);
    });

    it.each([
        ["has no name", { [MENU_PATH]: { _hid: MENU, label: "Main" } }],
        ["cannot be read", {}],
    ])("makes no PUT when the stored document %s", async (_what, stored) => {
        const { refused, writes } = await setup(stored);

        await refused("update_config", { type: "menu", hid: MENU, values: { name: "main" } });

        expect(writes()).toEqual([]);
    });

    it("makes no PUT when the stored bundle cannot be read", async () => {
        const { refused, writes } = await setup({ [MENU_PATH]: { _hid: MENU, name: "main" } });

        expect(await refused("update_config", { type: "menu", hid: MENU, values: { bundle: BUNDLE } })).toContain("could not be checked");
        expect(writes()).toEqual([]);
    });
});

describe("update_config on a field", () => {
    const FIELD_PATH = `/fields/${FIELD_NAME}`;
    const STORED_FIELD = { _hid: FIELD_NAME, name: "name", label: "Name", fieldType: "string" };

    it("updates without a read when fieldType is not sent", async () => {
        const { ok, calls } = await setup({ [FIELD_PATH]: STORED_FIELD });

        await ok("update_config", { type: "field", hid: FIELD_NAME, values: { label: "Full name" } });

        expect(calls).toEqual([{ method: "put", path: FIELD_PATH, body: { label: "Full name" } }]);
    });

    it("passes the unchanged fieldType after a fresh read", async () => {
        const { ok, calls } = await setup({ [FIELD_PATH]: STORED_FIELD });

        await ok("update_config", { type: "field", hid: FIELD_NAME, values: { fieldType: "string", label: "Full name" } });

        expect(calls).toEqual([
            { method: "get", path: FIELD_PATH, options: { cache: false } },
            { method: "put", path: FIELD_PATH, body: { fieldType: "string", label: "Full name" } },
        ]);
    });

    it("refuses a changed fieldType and makes no PUT", async () => {
        const { refused, writes } = await setup({ [FIELD_PATH]: STORED_FIELD });

        const text = await refused("update_config", { type: "field", hid: FIELD_NAME, values: { fieldType: "number" } });

        expect(text).toContain("string");
        expect(text).toContain("number");
        expect(text).toContain("stored values");
        expect(writes()).toEqual([]);
    });

    it.each([[null], [7], [{ type: "string" }]])("refuses a fieldType that is no text (%j)", async (fieldType) => {
        const { refused, writes } = await setup({ [FIELD_PATH]: STORED_FIELD });

        await refused("update_config", { type: "field", hid: FIELD_NAME, values: { fieldType } });

        expect(writes()).toEqual([]);
    });

    it("makes no PUT when the stored field type cannot be read", async () => {
        const { refused, writes } = await setup({ [FIELD_PATH]: { _hid: FIELD_NAME } });

        expect(await refused("update_config", { type: "field", hid: FIELD_NAME, values: { fieldType: "string" } })).toContain("could not be checked");
        expect(writes()).toEqual([]);
    });
});

describe("delete_config", () => {
    it.each([
        ["menu", MENU, `/menus/${MENU}`], ["persona", "Persona.6afc278c892fe6a8383f4a69", "/personas/Persona.6afc278c892fe6a8383f4a69"],
        ["fieldWidget", "FieldWidget.6afc278c892fe6a8383f4a69", "/fieldWidgets/FieldWidget.6afc278c892fe6a8383f4a69"],
    ])("deletes a %s at its path", async (type, hid, path) => {
        const { ok, calls } = await setup();

        expect(await ok("delete_config", { type, hid })).toEqual({ deleted: hid });
        expect(calls).toEqual([{ method: "delete", path }]);
    });

    it.each([
        ["entity", ENTITY], ["field", FIELD_NAME], ["view", VIEW], ["form", "Form.6afc278c892fe6a8383f4a69"],
        ["display", "Display.6afc278c892fe6a8383f4a69"], ["dashboard", "Dashboard.6afc278c892fe6a8383f4a69"], ["layout", "Layout.6afc278c892fe6a8383f4a69"],
    ])("refuses %s, herp has no delete for it", async (type, hid) => {
        const { refused, calls } = await setup();

        expect(await refused("delete_config", { type, hid })).toBe(`Error: The type ${type} cannot be deleted through these tools, herp has no delete for it.`);
        expect(calls).toEqual([]);
    });

    it("refuses a read-only type and an unknown one", async () => {
        const { refused, calls } = await setup();

        expect(await refused("delete_config", { type: "layoutEmbedded", hid: "LayoutEmbedded.6afc278c892fe6a8383f4a69" })).toContain("can only be read");
        expect(await refused("delete_config", { type: "app", hid: "App.6afc278c892fe6a8383f4a69" })).toContain("Unknown config type");
        expect(calls).toEqual([]);
    });

    it("refuses a hid that would change the path", async () => {
        const { refused, calls } = await setup();

        expect(await refused("delete_config", { type: "menu", hid: `${MENU}/../${VIEW}` })).toContain("no hid of the type menu");
        expect(await refused("delete_config", { type: "menu", hid: ENTITY })).toContain("no hid of the type menu");
        expect(calls).toEqual([]);
    });

    it("gives herp's refusal as the tool error", async () => {
        const { refused } = await setup({}, undefined, coreFailure(409, { message: "The menu is in use." }));

        expect(await refused("delete_config", { type: "menu", hid: MENU })).toContain("herp answered HTTP 409: The menu is in use.");
    });
});

describe("delete_config on a bundle", () => {
    /** Every list a bundle's documents can be in, and the installed apps. */
    const LIST_PATHS = [...CONFIG_CATALOG.filter((entry) => entry.type !== "bundle").map((entry) => entry.path), "/apps"];
    /** All of them empty, in the two shapes herp answers a list in. */
    const emptyLists = () => Object.fromEntries(LIST_PATHS.map((path, index) => [path, index % 2 === 0 ? [] : { data: [], length: 0 }]));
    const BUNDLE_PATH = `/bundles/${BUNDLE}`;

    it("reads every list fresh, then deletes a bundle nothing names", async () => {
        const lists = {
            ...emptyLists(),
            "/entities": { data: [{ _hid: ENTITY, name: "orders", bundle: OTHER_BUNDLE }], length: 1 },
            "/apps": { data: [{ _hid: APP, name: "mcp.herp.app", bundle: { _hid: OTHER_BUNDLE } }], length: 1 },
        };
        const { ok, calls } = await setup(lists);

        expect(await ok("delete_config", { type: "bundle", hid: BUNDLE })).toEqual({ deleted: BUNDLE });

        expect(LIST_PATHS).toHaveLength(16);
        expect(calls).toEqual([
            ...LIST_PATHS.map((path) => ({ method: "get", path, options: { cache: false } })),
            { method: "delete", path: BUNDLE_PATH },
        ]);
    });

    it.each([
        ["an entity", "/entities", { data: [{ _hid: ENTITY, name: "customers", bundle: BUNDLE }], length: 1 }, "customers"],
        ["a field, with the bundle populated", "/fields", [{ _hid: FIELD_NAME, name: "firstName", bundle: { _hid: BUNDLE, name: "sales" } }], "firstName"],
        ["a menu", "/menus", [{ _hid: MENU, name: "main", bundle: BUNDLE }], "main"],
        ["a workflow without a name", "/workflows", { data: [{ _hid: "Workflow.6afc2e48e25d5de98c30b709", bundle: BUNDLE }], length: 1 }, "Workflow.6afc2e48e25d5de98c30b709"],
    ])("refuses a bundle that still holds %s, names it, and sends no DELETE", async (_what, path, list, named) => {
        const { refused, writes } = await setup({ ...emptyLists(), [path]: list });

        const text = await refused("delete_config", { type: "bundle", hid: BUNDLE });

        expect(text).toContain(named);
        expect(text).toContain("still holds");
        expect(writes()).toEqual([]);
    });

    it("refuses the bundle of an installed app, names the app, and sends no DELETE", async () => {
        const { refused, writes } = await setup({ ...emptyLists(), "/apps": { data: [{ _hid: APP, name: "mcp.herp.app", bundle: BUNDLE }], length: 1 } });

        const text = await refused("delete_config", { type: "bundle", hid: BUNDLE });

        expect(text).toContain("mcp.herp.app");
        expect(text).toContain("installed app");
        expect(writes()).toEqual([]);
    });

    it("counts what it holds per type and names a few", async () => {
        const entities = Array.from({ length: 7 }, (_, index) => ({ _hid: `Entity.${index}`, name: `entity${index}`, bundle: BUNDLE }));
        const { refused } = await setup({ ...emptyLists(), "/entities": { data: entities, length: 7 }, "/forms": { data: [{ _hid: "Form.1", name: "edit", bundle: BUNDLE }], length: 1 } });

        const text = await refused("delete_config", { type: "bundle", hid: BUNDLE });

        expect(text).toContain("7 entity (entity0, entity1, entity2, …)");
        expect(text).toContain("1 form (edit)");
    });

    it.each([
        ["cannot be read", undefined],
        ["is no list", { rows: [] }],
    ])("sends no DELETE when a list %s", async (_what, list) => {
        const lists: Record<string, unknown> = { ...emptyLists(), "/dashboards": list };
        if (list === undefined) delete lists["/dashboards"];
        const { refused, writes } = await setup(lists);

        const text = await refused("delete_config", { type: "bundle", hid: BUNDLE });

        expect(text).toContain("could not be checked");
        expect(text).toContain("dashboard");
        expect(text).not.toContain("made-up");
        expect(writes()).toEqual([]);
    });

    it("sends no DELETE when the installed apps cannot be read", async () => {
        const lists: Record<string, unknown> = emptyLists();
        delete lists["/apps"];
        const { refused, writes } = await setup(lists);

        const text = await refused("delete_config", { type: "bundle", hid: BUNDLE });

        expect(text).toContain("could not be checked");
        expect(text).toContain("herp answered HTTP 404");
        expect(writes()).toEqual([]);
    });

    it("refuses a hid that is no bundle hid before any read", async () => {
        const { refused, calls } = await setup(emptyLists());

        expect(await refused("delete_config", { type: "bundle", hid: `${BUNDLE}/../${MENU}` })).toContain("no hid of the type bundle");
        expect(calls).toEqual([]);
    });
});
