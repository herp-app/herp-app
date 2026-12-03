import { describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type HerpConnect from "herp-connect";
import { buildAdminServer } from "./adminServer.js";

/**
 * @file Specs of the content tools through a real MCP client, on a fake `rest`: the path, the query
 * and the body of each call, the lean list answer with its note, the refusal of a bad bundle or
 * entity name, of a hid that is no content hid or would leave its URL path segment, of a reserved
 * key anywhere in the values, of a system field as input, of a bad filter, sort or populate path
 * (a reserved name in a dotted path too), of a filter or sort key that is no field of the entity
 * (read first) or that is herp's own condition (deleted, tenant, _id), of an answer that holds no
 * record (another tenant, a row the caller may not see), the default tenant and the merge rule in
 * the descriptions, the annotations, that there is no delete tool, and a failed call to herp as
 * readable tool error text.
 */

const TEMPLATE = "Content__pdf__pdfTemplate.6b0eba96711598a0c3686e23";
const TEMPLATE_PATH = `/content/pdf/pdfTemplate/${TEMPLATE}`;
const ENTITY_PATH = "/entities/pdf/pdfTemplate";
/** The entity as herp answers it: `fields` maps a field key to the field (populated) or its hid. */
const ENTITY = {
    _hid: "Entity.6b0eba96711598a0c3686e24",
    name: "pdfTemplate",
    fields: {
        name: { _hid: "Field__string.6b0eba96711598a0c3686e25", name: "name" },
        active: "Field__boolean.6b0eba96711598a0c3686e26",
        address: "Field__document.6b0eba96711598a0c3686e27",
        size: "Field__number.6b0eba96711598a0c3686e28",
    },
};

interface ICall {
    method: "get" | "post" | "put" | "delete";
    path: string;
    params?: unknown;
    body?: unknown;
}

/** Fails like axios: its config holds the key and signature of the call, so it must never be passed on. */
function coreFailure(status: number, data?: unknown) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        config: { headers: { "x-herp-api-key": "made-up-key", "x-herp-signature": "made-up-signature" } },
        response: { status, data },
    });
}

/** What herp answers to a write by default: the body with a hid, a label and the system fields. */
const savedRecord = (body: unknown): unknown => ({ _hid: TEMPLATE, _label: "Offer", ...(body as Record<string, unknown>), tenant: "t", createdAt: "2026-12-01" });

/**
 * A fake connector. A GET answers per path. A write answers what `written` makes of the body, the
 * saved record by default.
 */
async function setup(answers: Record<string, unknown> = {}, failure?: Error, written: (body: unknown) => unknown = savedRecord) {
    const calls: ICall[] = [];
    const fake = {
        rest: {
            get: async (path: string, params?: unknown) => {
                calls.push({ method: "get", path, params });
                if (failure) throw failure;
                if (!Object.hasOwn(answers, path)) throw coreFailure(404, { message: `Route GET:/api${path} not found` });
                return { data: answers[path] };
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
                return { data: {} };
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
    return { client, calls, ok, refused };
}

/** A list answer of the core: a page of rows and the count of every match. */
function page(count: number, total: number) {
    return { data: Array.from({ length: count }, (_value, index) => ({ _hid: `Content__pdf__pdfTemplate.${String(index).padStart(24, "0")}`, name: `t${index}` })), length: total };
}

describe("the content tools in the tool list", () => {
    it("marks the reads read only, create as adding and update as destructive", async () => {
        const { client } = await setup();

        const tools = (await client.listTools()).tools;
        const annotationsOf = (name: string) => tools.find((tool) => tool.name === name)?.annotations;

        expect(annotationsOf("list_content")).toEqual({ readOnlyHint: true });
        expect(annotationsOf("get_content")).toEqual({ readOnlyHint: true });
        expect(annotationsOf("create_content")).toEqual({ readOnlyHint: false, destructiveHint: false });
        expect(annotationsOf("update_content")).toEqual({ readOnlyHint: false, destructiveHint: true });
    });

    it("has no tool to delete a record", async () => {
        const { client } = await setup();

        const names = (await client.listTools()).tools.map((tool) => tool.name);

        expect(names.filter((name) => name.includes("content"))).toEqual(["list_content", "get_content", "create_content", "update_content"]);
    });

    it("states the merge rule of an update in its description", async () => {
        const { client } = await setup();

        const description = (await client.listTools()).tools.find((tool) => tool.name === "update_content")?.description ?? "";

        expect(description).toMatch(/A top-level key that is left out keeps its value/);
        expect(description).toMatch(/null/);
        expect(description).toMatch(/A sent list sets the length/);
        expect(description).toMatch(/same position/);
    });

    it("states the list exceptions of an update: item ids, replace and a list inside a map entry", async () => {
        const { client } = await setup();

        const description = (await client.listTools()).tools.find((tool) => tool.name === "update_content")?.description ?? "";

        expect(description).toMatch(/stableItemIds.*paired by its _hid.*an item sent without a _hid is a new item/);
        expect(description).toMatch(/updateItems: "replace".*as sent, with no merge/);
        expect(description).toMatch(/A list inside a map entry .*never gets shorter.*send the map entry as null first, then send it again/);
    });

    it.each(["list_content", "get_content", "create_content", "update_content"])("says in %s that it works in the default tenant", async (name) => {
        const { client } = await setup();

        const description = (await client.listTools()).tools.find((tool) => tool.name === name)?.description ?? "";

        expect(description).toMatch(/default tenant/);
    });
});

describe("list_content", () => {
    it("reads the list of the entity with the default limit", async () => {
        const { ok, calls } = await setup({ "/content/pdf/pdfTemplate": page(2, 2) });

        const result = await ok("list_content", { bundle: "pdf", entity: "pdfTemplate" });

        expect(calls).toEqual([{ method: "get", path: "/content/pdf/pdfTemplate", params: { limit: 20 } }]);
        expect(result).toEqual({ count: 2, total: 2, results: page(2, 2).data });
    });

    it("adds a note when not every match is shown", async () => {
        const { ok } = await setup({ "/content/pdf/pdfTemplate": page(20, 57) });

        const result = await ok("list_content", { bundle: "pdf", entity: "pdfTemplate" }) as Record<string, unknown>;

        expect(result).toMatchObject({ count: 20, total: 57 });
        expect(result.note).toMatch(/Showing 20 of 57/);
        expect(result.note).toMatch(/Do not page through/);
        expect(result.note).toMatch(/filter/);
    });

    it("passes a limit up to the max", async () => {
        const { ok, calls } = await setup({ "/content/pdf/pdfTemplate": page(0, 0) });

        await ok("list_content", { bundle: "pdf", entity: "pdfTemplate", limit: 100 });

        expect(calls[0].params).toEqual({ limit: 100 });
    });

    it("refuses a limit above the max without a call", async () => {
        const { client, calls } = await setup({ "/content/pdf/pdfTemplate": page(0, 0) });

        const result = await client.callTool({ name: "list_content", arguments: { bundle: "pdf", entity: "pdfTemplate", limit: 101 } });

        expect(result.isError).toBe(true);
        expect(calls).toEqual([]);
    });

    it("reads the entity first, then turns the filter into exact matches and the sort into the core's sort", async () => {
        const { ok, calls } = await setup({ [ENTITY_PATH]: ENTITY, "/content/pdf/pdfTemplate": page(0, 0) });

        await ok("list_content", {
            bundle: "pdf", entity: "pdfTemplate",
            filter: { name: "offer", active: true, "address.city": "Ulm", size: 3 },
            sort: { field: "createdAt", direction: "asc" },
        });

        expect(calls.map((call) => call.path)).toEqual([ENTITY_PATH, "/content/pdf/pdfTemplate"]);
        expect(calls[1].params).toEqual({
            limit: 20,
            filter: JSON.stringify({ _hid: "", fields: { name: { $eq: "offer" }, active: { $eq: "true" }, "address.city": { $eq: "Ulm" }, size: { $eq: "3" } } }),
            sort: JSON.stringify({ createdAt: 1 }),
        });
    });

    it("sorts descending when no direction is given", async () => {
        const { ok, calls } = await setup({ [ENTITY_PATH]: ENTITY, "/content/pdf/pdfTemplate": page(0, 0) });

        await ok("list_content", { bundle: "pdf", entity: "pdfTemplate", sort: { field: "updatedAt" } });

        expect(calls[1].params).toEqual({ limit: 20, sort: JSON.stringify({ updatedAt: -1 }) });
    });

    it.each(["_hid", "createdAt", "updatedAt", "createdBy", "updatedBy"])("takes the record field %s as a filter and a sort key", async (key) => {
        const { ok, calls } = await setup({ [ENTITY_PATH]: ENTITY, "/content/pdf/pdfTemplate": page(0, 0) });

        await ok("list_content", { bundle: "pdf", entity: "pdfTemplate", filter: { [key]: "x" }, sort: { field: key } });

        expect(calls[1].params).toEqual({
            limit: 20,
            filter: JSON.stringify({ _hid: "", fields: { [key]: { $eq: "x" } } }),
            sort: JSON.stringify({ [key]: -1 }),
        });
    });

    it.each(["city", "city.name", "addresses.city", "_label"])("refuses the filter key %j that is no field of the entity, naming the valid keys", async (key) => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: ENTITY, "/content/pdf/pdfTemplate": page(0, 0) });

        const text = await refused("list_content", { bundle: "pdf", entity: "pdfTemplate", filter: { [key]: "x" } });

        expect(text).toContain(`The filter key ${JSON.stringify(key)} is no field of pdf/pdfTemplate`);
        expect(text).toContain("name, active, address, size, _hid, createdAt, updatedAt, createdBy, updatedBy");
        expect(calls.map((call) => call.path)).toEqual([ENTITY_PATH]);
    });

    it("refuses a sort field that is no field of the entity, naming the valid keys", async () => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: ENTITY, "/content/pdf/pdfTemplate": page(0, 0) });

        const text = await refused("list_content", { bundle: "pdf", entity: "pdfTemplate", sort: { field: "price" } });

        expect(text).toContain("The sort field \"price\" is no field of pdf/pdfTemplate");
        expect(text).toContain("name, active, address, size");
        expect(calls.map((call) => call.path)).toEqual([ENTITY_PATH]);
    });

    it.each([[""], [undefined], [null], [{ _hid: "Entity.6b0eba96711598a0c3686e24" }]])("refuses a filter when herp gives no entity with fields (%j)", async (entityAnswer) => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: entityAnswer, "/content/pdf/pdfTemplate": page(0, 0) });

        expect(await refused("list_content", { bundle: "pdf", entity: "pdfTemplate", filter: { name: "x" } }))
            .toContain("herp gave no entity pdf/pdfTemplate with fields");
        expect(calls.map((call) => call.path)).toEqual([ENTITY_PATH]);
    });

    it.each(["deleted", "tenant", "_id"])("refuses herp's own condition %s as a filter key and as a sort field without a call", async (key) => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: ENTITY, "/content/pdf/pdfTemplate": page(0, 0) });

        expect(await refused("list_content", { bundle: "pdf", entity: "pdfTemplate", filter: { [key]: "x" } }))
            .toContain(`"${key}" cannot be filtered or sorted by`);
        expect(await refused("list_content", { bundle: "pdf", entity: "pdfTemplate", sort: { field: key } }))
            .toContain(`"${key}" cannot be filtered or sorted by`);
        expect(calls).toEqual([]);
    });

    it.each(["a/b", "$where", "constructor", "prototype", "a..b", ".a", "a b", "", "address.__proto__", "address.constructor", "address.prototype"])("refuses the filter key %j without a call", async (key) => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: ENTITY, "/content/pdf/pdfTemplate": page(0, 0) });

        expect(await refused("list_content", { bundle: "pdf", entity: "pdfTemplate", filter: JSON.parse(JSON.stringify({ [key]: "x" })) }))
            .toContain(`The filter key ${JSON.stringify(key)} is not valid`);
        expect(calls).toEqual([]);
    });

    it.each([[{ $ne: "x" }], [["a"]], [null]])("refuses a filter value that is no plain value (%j)", async (value) => {
        const { refused, calls } = await setup();

        expect(await refused("list_content", { bundle: "pdf", entity: "pdfTemplate", filter: { name: value } })).toContain("exact");
        expect(calls).toEqual([]);
    });

    it.each(["a/b", "constructor", "address.__proto__", "address.constructor", "__x"])("refuses the sort field %j without a call", async (field) => {
        const { refused, calls } = await setup({ [ENTITY_PATH]: ENTITY, "/content/pdf/pdfTemplate": page(0, 0) });

        expect(await refused("list_content", { bundle: "pdf", entity: "pdfTemplate", sort: { field } }))
            .toContain(`The sort field ${JSON.stringify(field)} is not valid`);
        expect(calls).toEqual([]);
    });

    it.each([
        ["bundle", "p/df"], ["bundle", ".."], ["bundle", "pdf?x=1"], ["bundle", "pdf#x"], ["bundle", "pdf%2F"], ["bundle", ""],
        ["entity", "a/b"], ["entity", "."], ["entity", "pdf template"],
    ])("refuses the %s name %j without a call", async (key, name) => {
        const { refused, calls } = await setup();

        expect(await refused("list_content", { bundle: "pdf", entity: "pdfTemplate", [key]: name })).toContain(`${key} name`);
        expect(calls).toEqual([]);
    });

    it("passes herp's reason on as a tool error", async () => {
        const { refused } = await setup({}, coreFailure(403, { message: "You have no permission to read pdfTemplate" }));

        expect(await refused("list_content", { bundle: "pdf", entity: "pdfTemplate" }))
            .toBe("Error: herp answered HTTP 403: You have no permission to read pdfTemplate");
    });
});

describe("get_content", () => {
    it("reads one record by its hid", async () => {
        const { ok, calls } = await setup({ [TEMPLATE_PATH]: { _hid: TEMPLATE, name: "offer" } });

        expect(await ok("get_content", { hid: TEMPLATE })).toEqual({ _hid: TEMPLATE, name: "offer" });
        expect(calls).toEqual([{ method: "get", path: TEMPLATE_PATH, params: undefined }]);
    });

    it("passes the populate paths", async () => {
        const { ok, calls } = await setup({ [TEMPLATE_PATH]: { _hid: TEMPLATE } });

        await ok("get_content", { hid: TEMPLATE, populate: ["customer", "positions.article"] });

        expect(calls[0].params).toEqual({ populate: ["customer", "positions.article"] });
    });

    it.each([
        `${TEMPLATE}/schema/x`, `${TEMPLATE}?populateLevel=5`, `${TEMPLATE}#x`, `${TEMPLATE}%2F`, `${TEMPLATE}/../../apps`,
        "Content__pdf__pdfTemplate.6b0eba96", "Content__pdf__pdfTemplate.6b0eba96711598a0c3686e2g",
        "Content__p/df__pdfTemplate.6b0eba96711598a0c3686e23", "Content__..__pdfTemplate.6b0eba96711598a0c3686e23",
        "Content__pdf__..6b0eba96711598a0c3686e23", "Content__pdf.6b0eba96711598a0c3686e23",
        "Content__pdf__pdf__template.6b0eba96711598a0c3686e23", "Entity.6b0eba96711598a0c3686e23", "pdfTemplate", "",
    ])("refuses the hid %j without a call", async (hid) => {
        const { refused, calls } = await setup();

        expect(await refused("get_content", { hid })).toContain("is no content hid");
        expect(calls).toEqual([]);
    });

    it.each([[""], [undefined], [null], [{}], [{ name: "offer" }], [[{ _hid: TEMPLATE }]]])("refuses an answer that holds no record (%j)", async (record) => {
        const { refused, calls } = await setup({ [TEMPLATE_PATH]: record });

        expect(await refused("get_content", { hid: TEMPLATE }))
            .toBe(`Error: herp gave no record ${TEMPLATE}: it does not exist, it is not in the default tenant, or you may not see it.`);
        expect(calls).toHaveLength(1);
    });

    it("refuses an empty answer with populate paths too", async () => {
        const { refused } = await setup({ [TEMPLATE_PATH]: "" });

        expect(await refused("get_content", { hid: TEMPLATE, populate: ["customer"] })).toContain("not in the default tenant");
    });

    it.each([["a/b"], ["a..b"], ["__proto__"], ["a?b"], ["constructor"], ["positions.__proto__"], ["positions.constructor"]])("refuses the populate path %j without a call", async (path) => {
        const { refused, calls } = await setup({ [TEMPLATE_PATH]: { _hid: TEMPLATE } });

        expect(await refused("get_content", { hid: TEMPLATE, populate: [path] })).toContain("populate");
        expect(calls).toEqual([]);
    });

    it("refuses more populate paths than herp takes", async () => {
        const { refused, calls } = await setup();

        const populate = Array.from({ length: 33 }, (_value, index) => `field${index}`);

        expect(await refused("get_content", { hid: TEMPLATE, populate })).toContain("32");
        expect(calls).toEqual([]);
    });
});

describe("create_content", () => {
    it("posts the values to the entity and answers the hid and the label", async () => {
        const { ok, calls } = await setup();
        const values = { name: "offer", blocks: [{ type: "qrCode", value: "x", _hid: "Item.6b0eba9ec09cffc8f11e81b5" }], meta: { a: 1 } };

        expect(await ok("create_content", { bundle: "pdf", entity: "pdfTemplate", values })).toEqual({ _hid: TEMPLATE, _label: "Offer" });
        expect(calls).toEqual([{ method: "post", path: "/content/pdf/pdfTemplate", body: values }]);
    });

    it.each(["_hid", "_id", "tenant", "createdBy", "createdAt", "updatedBy", "updatedAt", "deleted"])("refuses the system field %s", async (key) => {
        const { refused, calls } = await setup();

        expect(await refused("create_content", { bundle: "pdf", entity: "pdfTemplate", values: { name: "x", [key]: "y" } }))
            .toContain(`"${key}" is a system field`);
        expect(calls).toEqual([]);
    });

    it.each([
        ["constructor", { constructor: 1 }],
        ["prototype", { a: { prototype: 1 } }],
        ["__migration", { __migration: [] }],
        ["__x", { blocks: [{ settings: { __x: 1 } }] }],
        ["__proto__", JSON.parse('{"blocks":[{"__proto__":{"polluted":1}}]}')],
    ])("refuses the reserved key %s anywhere in the values", async (key, values) => {
        const { refused, calls } = await setup();

        expect(await refused("create_content", { bundle: "pdf", entity: "pdfTemplate", values }))
            .toContain(`${JSON.stringify(key)} is a reserved name`);
        expect(calls).toEqual([]);
    });

    it("never passes a top-level __proto__ key on to herp", async () => {
        const { client, calls } = await setup();

        await client.callTool({ name: "create_content", arguments: { bundle: "pdf", entity: "pdfTemplate", values: JSON.parse('{"name":"x","__proto__":{"label":"y"}}') } });

        // The input parser drops a top-level __proto__ key, so the write goes out without it.
        expect(calls).toHaveLength(1);
        expect(calls[0].method).toBe("post");
        expect(Object.keys(calls[0].body as object)).toEqual(["name"]);
        expect(JSON.stringify(calls[0].body)).toBe('{"name":"x"}');
    });

    it.each([[""], [undefined], [null], [{}], [{ _label: "Offer" }]])("refuses an answer that holds no saved record (%j)", async (record) => {
        const { refused, calls } = await setup({}, undefined, () => record);

        expect(await refused("create_content", { bundle: "pdf", entity: "pdfTemplate", values: { name: "x" } }))
            .toBe("Error: herp saved nothing: its answer holds no record of pdf/pdfTemplate.");
        expect(calls).toHaveLength(1);
    });

    it("refuses a bad bundle name without a call", async () => {
        const { refused, calls } = await setup();

        expect(await refused("create_content", { bundle: "../x", entity: "pdfTemplate", values: { name: "x" } })).toContain("bundle name");
        expect(calls).toEqual([]);
    });

    it("passes herp's reason on as a tool error", async () => {
        const { refused } = await setup({}, coreFailure(400, { message: "This field is required", path: ["name"] }));

        expect(await refused("create_content", { bundle: "pdf", entity: "pdfTemplate", values: {} }))
            .toBe("Error: herp answered HTTP 400: This field is required (path: name)");
    });
});

describe("update_content", () => {
    it("puts the values to the record as they are, null included", async () => {
        const { ok, calls } = await setup();
        const values = { description: null, blocks: [{ type: "text" }], meta: { a: null } };

        expect(await ok("update_content", { hid: TEMPLATE, values })).toEqual({ _hid: TEMPLATE, _label: "Offer" });
        expect(calls).toEqual([{ method: "put", path: TEMPLATE_PATH, body: values }]);
    });

    it.each([[""], [undefined], [null], [{}], [{ _label: "Offer" }]])("refuses an answer that holds no saved record (%j)", async (record) => {
        const { refused, calls } = await setup({}, undefined, () => record);

        expect(await refused("update_content", { hid: TEMPLATE, values: { name: "x" } }))
            .toBe(`Error: herp saved nothing: ${TEMPLATE} is not in the default tenant, or you may not see it.`);
        expect(calls).toHaveLength(1);
    });

    it("refuses an answer that names another record", async () => {
        const { refused } = await setup({}, undefined, () => ({ _hid: "Content__pdf__pdfTemplate.000000000000000000000001" }));

        expect(await refused("update_content", { hid: TEMPLATE, values: { name: "x" } })).toContain("herp saved nothing");
    });

    it("refuses an update that sets nothing", async () => {
        const { refused, calls } = await setup();

        expect(await refused("update_content", { hid: TEMPLATE, values: {} })).toContain("sets nothing");
        expect(calls).toEqual([]);
    });

    it.each(["_hid", "tenant", "deleted", "updatedAt"])("refuses the system field %s", async (key) => {
        const { refused, calls } = await setup();

        expect(await refused("update_content", { hid: TEMPLATE, values: { [key]: true } })).toContain("is a system field");
        expect(calls).toEqual([]);
    });

    it("refuses a reserved key deep in the values", async () => {
        const { refused, calls } = await setup();

        expect(await refused("update_content", { hid: TEMPLATE, values: { a: [[{ b: { constructor: {} } }]] } })).toContain("reserved name");
        expect(calls).toEqual([]);
    });

    it.each([`${TEMPLATE}/schema/x`, "Entity.6b0eba96711598a0c3686e23", `${TEMPLATE}?skipVersion=true`])("refuses the hid %j without a call", async (hid) => {
        const { refused, calls } = await setup();

        expect(await refused("update_content", { hid, values: { name: "x" } })).toContain("is no content hid");
        expect(calls).toEqual([]);
    });
});
