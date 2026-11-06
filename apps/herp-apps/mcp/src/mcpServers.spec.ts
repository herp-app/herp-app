import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import type HerpConnect from "herp-connect";
import { buildUserServer } from "./mcpServers.js";
import type { IAiTask, IAiTaskKindBlock } from "./taskRegistry.js";

/**
 * @file Specs of the user server through a real MCP client: one tool per usable task with the inputs
 * its kind block chose, a task without a kind, what `visible` hides, a shared or inherited name, a
 * null list filter, a failing tool, and whose connector a tool runs on.
 */

function task(name: string, overrides: Partial<IAiTask> = {}): IAiTask {
    return { _hid: `Content__mcp__aiTask.${name}`, name, kind: { search: {} }, targetBundle: "crm", targetEntity: "customers", ...overrides };
}

const CUSTOMER = { _hid: "Content__crm__customers.1", customerNumber: "7", city: "Ulm" };

function connector(failure?: Error) {
    const calls: Array<{ path: string; body: unknown }> = [];
    const fake = {
        rest: {
            post: async (path: string, body: unknown) => {
                calls.push({ path, body });
                if (failure) throw failure;
                return { data: { hits: [], total: 0 } };
            },
        },
        content: {
            listRaw: async () => ({ data: [CUSTOMER], length: 1 }),
        },
    } as unknown as HerpConnect;
    return { fake, calls };
}

async function connect(server: McpServer) {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "spec", version: "1.0.0" });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    return client;
}

async function listed(tasks: IAiTask[], visible?: ReadonlySet<string>) {
    const client = await connect(buildUserServer(tasks, connector().fake, visible));
    return (await client.listTools()).tools;
}

describe("buildUserServer", () => {
    let warn: ReturnType<typeof jest.spyOn>;

    beforeEach(() => {
        warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
        warn.mockRestore();
    });

    it("offers one tool per task, with the inputs of its kind", async () => {
        const tools = await listed([
            task("search", { label: "Search", description: "Finds things." }),
            task("list", { kind: { list: { filterFields: ["number", "name"] } } }),
            task("get", { kind: { get: "hid" } }),
        ]);

        expect(tools.map((tool) => tool.name)).toEqual(["search", "list", "get"]);
        expect(tools[0]).toMatchObject({ title: "Search", description: "Finds things." });
        expect(Object.keys(tools[0].inputSchema.properties ?? {})).toEqual(["query"]);
        expect(tools[1].description).toBe("list Provide at least one of: number, name.");
        expect(Object.keys(tools[1].inputSchema.properties ?? {})).toEqual(["number", "name"]);
        expect(Object.keys(tools[2].inputSchema.properties ?? {})).toEqual(["hid"]);
    });

    it("skips a list without filter fields and warns", async () => {
        const tools = await listed([task("usable"), task("broken", { kind: { list: {} } })]);

        expect(tools.map((tool) => tool.name)).toEqual(["usable"]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"broken"'));
    });

    it("skips a task whose block holds no single kind it knows, and warns", async () => {
        const unknownChoice: Record<string, unknown> = { create: {} };
        const tools = await listed([
            task("usable"),
            task("unchosen", { kind: { _hid: "Field_block_a_search.1" } }),
            task("twice", { kind: { search: {}, get: "hid" } }),
            task("unknown", { kind: unknownChoice as IAiTaskKindBlock }),
        ]);

        expect(tools.map((tool) => tool.name)).toEqual(["usable"]);
        expect(warn).toHaveBeenCalledTimes(3);
        expect(warn).toHaveBeenCalledWith('aiTask "unchosen": no kind chosen (search, list or get) — skipped');
    });

    it("runs a search with the limit of its search alternative", async () => {
        const { fake, calls } = connector();
        const client = await connect(buildUserServer([task("find", { kind: { search: { resultLimit: 7 } } })], fake));

        await client.callTool({ name: "find", arguments: { query: "acme" } });

        expect(calls).toEqual([{ path: "/content/search", body: { q: "acme", types: ["crm/customers"], limit: 7 } }]);
    });

    it("answers a tool list with method-not-found when no task is registered", async () => {
        const client = await connect(buildUserServer([], connector().fake));

        const refused = await client.listTools().catch((error: unknown) => error);

        expect(refused).toBeInstanceOf(McpError);
        expect((refused as McpError).code).toBe(ErrorCode.MethodNotFound);
    });

    it("hides what `visible` leaves out, and lists everything without it", async () => {
        const tasks = [task("seen"), task("hidden")];

        expect((await listed(tasks)).map((tool) => tool.name)).toEqual(["seen", "hidden"]);
        expect((await listed(tasks, new Set([tasks[0]._hid]))).map((tool) => tool.name)).toEqual(["seen"]);
    });

    it("still answers a tool list when everything is hidden", async () => {
        await expect(listed([task("hidden")], new Set())).resolves.toEqual([]);
    });

    it("keeps the first task of a name, so a duplicate can never throw", async () => {
        const first = task("find", { _hid: "Content__mcp__aiTask.first", description: "The first." });
        const second = task("find", { _hid: "Content__mcp__aiTask.second", description: "The second." });

        const tools = await listed([first, second]);

        expect(tools.map((tool) => tool.description)).toEqual(["The first."]);
    });

    it("hides the name with its first task: the second one never takes over", async () => {
        const first = task("find", { _hid: "Content__mcp__aiTask.first" });
        const second = task("find", { _hid: "Content__mcp__aiTask.second" });

        await expect(listed([first, second], new Set([second._hid]))).resolves.toEqual([]);
    });

    it("lets a task keep a name only an unusable task held before it", async () => {
        const broken = task("find", { _hid: "Content__mcp__aiTask.broken", kind: { list: {} } });
        const usable = task("find", { _hid: "Content__mcp__aiTask.usable", description: "Usable." });

        const tools = await listed([broken, usable]);

        expect(tools.map((tool) => tool.description)).toEqual(["Usable."]);
    });

    it("skips a task named after an inherited key, so it cannot throw the others away", async () => {
        const tools = await listed([task("constructor"), task("usable")]);

        expect(tools.map((tool) => tool.name)).toEqual(["usable"]);
        expect(warn).toHaveBeenCalledWith('aiTask "constructor": that name cannot be a tool name, skipped');
    });

    describe("a list filter that is null", () => {
        const findCustomer = task("findCustomer", { kind: { list: { filterFields: ["customerNumber", "city"] } } });

        it("is allowed by the advertised schema, which still asks for no filter in particular", async () => {
            const [tool] = await listed([findCustomer]);

            expect(tool.inputSchema.required).toBeUndefined();
            expect(tool.inputSchema.properties?.city).toMatchObject({ anyOf: [{ type: ["string", "number", "boolean"] }, { type: "null" }] });
        });

        it("counts as left out", async () => {
            const client = await connect(buildUserServer([findCustomer], connector().fake));

            const answer = await client.callTool({ name: "findCustomer", arguments: { customerNumber: "7", city: null } });

            expect(answer.isError).toBeUndefined();
            expect(answer.content).toEqual([{ type: "text", text: JSON.stringify({ count: 1, total: 1, results: [CUSTOMER] }, null, 2) }]);
        });

        it("answers the missing filter when every filter is null", async () => {
            const client = await connect(buildUserServer([findCustomer], connector().fake));

            await expect(client.callTool({ name: "findCustomer", arguments: { customerNumber: null, city: null } })).resolves.toEqual({
                content: [{ type: "text", text: "Error: Provide at least one filter: customerNumber, city" }],
                isError: true,
            });
        });
    });

    it("runs a tool on the connector it was given", async () => {
        const { fake, calls } = connector();
        const client = await connect(buildUserServer([task("find")], fake));

        const answer = await client.callTool({ name: "find", arguments: { query: "acme" } });

        expect(answer.isError).toBeUndefined();
        expect(calls).toEqual([{ path: "/content/search", body: { q: "acme", types: ["crm/customers"], limit: 3 } }]);
    });

    it("answers a failing tool with isError instead of failing the exchange", async () => {
        const { fake } = connector(new Error("Request failed with status code 403"));
        const client = await connect(buildUserServer([task("find")], fake));

        await expect(client.callTool({ name: "find", arguments: { query: "acme" } })).resolves.toEqual({
            content: [{ type: "text", text: "Error: Request failed with status code 403" }],
            isError: true,
        });
    });
});
