import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import Fastify from "fastify";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type HerpApp from "herp-app";
import HerpConnect from "herp-connect";
import { registerMcpRoutes } from "./mcpRoutes.js";
import type { IAiTask, IAiWorkflowTask } from "./taskRegistry.js";

/**
 * @file Specs of the public MCP endpoints, which keep what outside clients rely on: key headers
 * only, a tool list that hides what the key's user may not read or start, 401 for a key the core
 * refuses at a probe, a tool call that runs unprobed, a create task offered and run with the
 * caller's keys on the app's api target (the create gets the call's abort signal), a 500
 * JSON-RPC error when the server throws, the stateless refusals, and no /mcp/admin endpoint any more. The real connector is built from the
 * headers; its content and rest clients are replaced, so nothing leaves the process.
 */

const MCP_HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };
const KEY_HEADERS = { "x-herp-api-key": "made-up-key", "x-herp-api-secret": "made-up-secret" };
const MISSING_KEYS = "Missing x-herp-api-key / x-herp-api-secret headers.";

const TOOLS_LIST = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };
const INITIALIZE = {
    jsonrpc: "2.0", id: 2, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "spec", version: "1.0.0" } },
};

function task(name: string, overrides: Partial<IAiTask> = {}): IAiTask {
    return {
        _hid: `Content__mcp__aiTask.${name}`, name, kind: { list: { filterFields: ["number"] } }, targetBundle: "crm",
        targetEntity: "customers", ...overrides,
    };
}

const WORKFLOW = "Workflow.6afc2255e6b81e0732593deb";
const TRIGGER_INFO = `/workflows/${WORKFLOW}/trigger-info?source=manual`;

function workflowTask(name: string): IAiWorkflowTask {
    return { _hid: `Content__mcp__aiTask.${name}`, name, kind: { workflow: {} }, start: { workflow: WORKFLOW, inputFields: [] } };
}

/** Fails like axios: its config holds the key and signature of the call, so it must never be passed on. */
function failure(status: number, data?: unknown) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        config: { headers: { "x-herp-api-key": "made-up-key", "x-herp-signature": "made-up-signature" } },
        response: { status, data },
    });
}

function setup(options: { tasks?: IAiTask[]; adminTools?: boolean; override?: Record<string, unknown> } = {}) {
    const loads = jest.fn(async () => options.tasks ?? [task("first"), task("second")]);
    const app = {
        configuration: {
            get: () => ({
                connection: { host: "http://core.invalid", port: 1, routePrefix: "/api" },
                app: { adminTools: options.adminTools },
            }),
        },
        connector: { config: options.override ?? {} },
    } as unknown as HerpApp;

    const instance = Fastify();
    registerMcpRoutes(instance, app, { loadEnabled: loads });

    const post = (url: string, message: unknown, headers: Record<string, string> = KEY_HEADERS) => instance.inject({
        method: "POST",
        url,
        headers: { ...MCP_HEADERS, ...headers },
        payload: JSON.stringify(message),
    });
    return { instance, post, loads };
}

describe("public MCP routes", () => {
    // What the core answers a probe with, by entity name or trigger info path; nothing means it answers.
    let refusals: Record<string, Error> = {};
    const listHidsRaw = jest.fn(async (_bundle: string, entity: string, _params: unknown) => {
        if (refusals[entity]) throw refusals[entity];
        return { data: [], length: 0 };
    });
    const restGet = jest.fn(async (path: string, _params?: unknown, _options?: unknown) => {
        if (refusals[path]) throw refusals[path];
        return { data: { disabled: false } };
    });
    const listRaw = jest.fn(async () => ({ data: [{ _hid: "Content__crm__customers.1" }], length: 1 }));
    const createRaw = jest.fn(async (_bundle: string, _entity: string, _values: unknown, _options?: { signal?: AbortSignal }) => ({ _hid: "Content__crm__customers.2", number: "8" }));
    let content: ReturnType<typeof spyOnContent>;

    function spyOnContent() {
        return jest.spyOn(HerpConnect.prototype, "content", "get")
            .mockReturnValue({ listHidsRaw, listRaw, createRaw } as unknown as HerpConnect["content"]);
    }

    beforeEach(() => {
        refusals = {};
        content = spyOnContent();
        jest.spyOn(HerpConnect.prototype, "rest", "get").mockReturnValue({ get: restGet } as unknown as HerpConnect["rest"]);
        jest.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe("POST /mcp", () => {

        it("hides tasks the key's user may not read", async () => {
            refusals = { orders: failure(403, { reason: "missing-permission" }) };
            const { post } = setup({ tasks: [task("first"), task("second", { targetEntity: "orders" }), task("third")] });

            const response = await post("/mcp", TOOLS_LIST);

            expect(response.statusCode).toBe(200);
            expect(response.json().result.tools.map((tool: { name: string }) => tool.name)).toEqual(["first", "third"]);
            // One probe per target, as the caller.
            expect(listHidsRaw.mock.calls).toEqual([["crm", "customers", { limit: 1 }], ["crm", "orders", { limit: 1 }]]);
            expect((content.mock.contexts[0] as HerpConnect).config).toMatchObject({ apiKey: "made-up-key", apiSecret: "made-up-secret" });
        });

        it("hides a workflow task the key's user may not start, and lists it when the start probe answers", async () => {
            const { post } = setup({ tasks: [task("first"), workflowTask("start")] });

            const allowed = await post("/mcp", TOOLS_LIST);
            refusals = { [TRIGGER_INFO]: failure(403) };
            const refused = await post("/mcp", TOOLS_LIST);

            expect(allowed.json().result.tools.map((tool: { name: string }) => tool.name)).toEqual(["first", "start"]);
            expect(refused.json().result.tools.map((tool: { name: string }) => tool.name)).toEqual(["first"]);
            expect(restGet).toHaveBeenCalledWith(TRIGGER_INFO, undefined, { cache: false });
        });

        it("probes a tool list inside a batch too", async () => {
            refusals = { orders: failure(403) };
            const { post } = setup({ tasks: [task("first"), task("second", { targetEntity: "orders" })] });

            const response = await post("/mcp", [TOOLS_LIST]);

            expect(response.statusCode).toBe(200);
            // The transport answers a batch of one message with that one answer.
            expect(response.json().result.tools.map((tool: { name: string }) => tool.name)).toEqual(["first"]);
        });

        it.each([
            ["with the core's reason", failure(401, { reason: "unknown-api-key" }), "herp refused the api key: unknown-api-key."],
            ["without a reason", failure(401), "herp refused the api key: HTTP 401."],
        ])("answers 401 to a tool list with a key the core refuses, %s", async (_case, outcome, message) => {
            refusals = { customers: outcome };
            const { post } = setup();

            const response = await post("/mcp", TOOLS_LIST);

            expect(response.statusCode).toBe(401);
            expect(response.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message }, id: null });
            expect(response.body).not.toContain("made-up");
        });

        it("answers 401 for a refused key at a start probe as well", async () => {
            refusals = { [TRIGGER_INFO]: failure(401) };
            const { post } = setup({ tasks: [workflowTask("start")] });

            const response = await post("/mcp", TOOLS_LIST);

            expect(response.statusCode).toBe(401);
            expect(response.json().error.message).toBe("herp refused the api key: HTTP 401.");
        });

        it("probes nothing when no task exists, so any key gets the answer of a server without tools", async () => {
            const { post } = setup({ tasks: [] });

            const response = await post("/mcp", TOOLS_LIST);

            expect(response.statusCode).toBe(200);
            expect(response.json().error.code).toBe(-32601);
            expect(listHidsRaw).not.toHaveBeenCalled();
            expect(restGet).not.toHaveBeenCalled();
        });

        it("probes only a tool list: another message is answered unprobed", async () => {
            refusals = { customers: failure(401) };
            const { post } = setup();

            const response = await post("/mcp", INITIALIZE);

            expect(response.statusCode).toBe(200);
            expect(response.json().result.serverInfo).toBeDefined();
            expect(listHidsRaw).not.toHaveBeenCalled();
        });

        it("runs a tool with the caller's key pair", async () => {
            const { post } = setup();

            const response = await post("/mcp", { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "first", arguments: { number: "7" } } });

            expect(response.json().result.isError).toBeUndefined();
            expect(listRaw).toHaveBeenCalledTimes(1);
            // A tool's run is left to the caller's rights in the core.
            expect(listHidsRaw).not.toHaveBeenCalled();
            expect((content.mock.contexts[0] as HerpConnect).config).toMatchObject({ apiKey: "made-up-key", apiSecret: "made-up-secret" });
        });

        it("offers a create task and runs it with the caller's key pair", async () => {
            const addCustomer = task("addCustomer", { kind: { create: { inputFields: ["number"] } }, targetFields: { number: "string" } });
            const { post } = setup({ tasks: [task("first"), addCustomer] });

            const list = await post("/mcp", TOOLS_LIST);
            const response = await post("/mcp", { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "addCustomer", arguments: { number: "8" } } });

            expect(list.json().result.tools.map((tool: { name: string }) => tool.name)).toEqual(["first", "addCustomer"]);
            expect(response.json().result.isError).toBeUndefined();
            expect(JSON.parse(response.json().result.content[0].text)).toEqual({ _hid: "Content__crm__customers.2", number: "8" });
            expect(createRaw).toHaveBeenCalledTimes(1);
            expect(createRaw).toHaveBeenCalledWith("crm", "customers", { number: "8" }, { signal: expect.any(AbortSignal) });
            expect((content.mock.contexts[0] as HerpConnect).config).toMatchObject({ apiKey: "made-up-key", apiSecret: "made-up-secret" });
        });

        it("answers instead of failing when two tasks share a name", async () => {
            const { post } = setup({ tasks: [task("find", { description: "First." }), task("find", { description: "Second." })] });

            const response = await post("/mcp", TOOLS_LIST);

            expect(response.statusCode).toBe(200);
            expect(response.json().result.tools).toHaveLength(1);
            expect(response.json().result.tools[0].description).toContain("First.");
        });

        it("builds the connector on the app's api target, env overrides first, with the caller's key pair", async () => {
            const { post } = setup({ override: { host: "http://managed.invalid", port: 2 } });

            await post("/mcp", TOOLS_LIST);

            expect((content.mock.contexts[0] as HerpConnect).config).toEqual({
                host: "http://managed.invalid", port: 2, routePrefix: "/api", apiKey: "made-up-key", apiSecret: "made-up-secret",
            });
        });

        it.each([
            ["an empty key", { "x-herp-api-key": "", "x-herp-api-secret": "made-up-secret" }],
            ["no secret", { "x-herp-api-key": "made-up-key" }],
        ])("answers 401 for %s", async (_case, headers) => {
            const { post, loads } = setup();

            const response = await post("/mcp", TOOLS_LIST, headers);

            expect(response.statusCode).toBe(401);
            expect(response.json().error.message).toBe(MISSING_KEYS);
            expect(loads).not.toHaveBeenCalled();
        });

        it("answers a 500 JSON-RPC error when the server throws, without the reason", async () => {
            jest.spyOn(McpServer.prototype, "connect").mockRejectedValue(new Error("made-up-secret went wrong"));
            const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
            const { post } = setup();

            const response = await post("/mcp", INITIALIZE);

            expect(response.statusCode).toBe(500);
            expect(response.headers["content-type"]).toBe("application/json");
            expect(response.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: "Internal server error" }, id: null });
            expect(logged).toHaveBeenCalledTimes(1);
        });

        it("takes no user token: without key headers it answers 401", async () => {
            const { post, loads } = setup();

            const response = await post("/mcp", TOOLS_LIST, { "x-herp-user-token": "made-up-token" });

            expect(response.statusCode).toBe(401);
            expect(response.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: MISSING_KEYS }, id: null });
            expect(loads).not.toHaveBeenCalled();
        });

        it("still asks an outside client for the streamable accept header", async () => {
            const { post } = setup();

            const response = await post("/mcp", TOOLS_LIST, { ...KEY_HEADERS, accept: "application/json" });

            expect(response.statusCode).toBe(406);
        });
    });

    describe("/mcp/admin", () => {

        it("is gone: the admin tools live in the mcp-admin app", async () => {
            const { instance, post } = setup();

            expect((await post("/mcp/admin", INITIALIZE)).statusCode).toBe(404);
            for (const method of ["GET", "DELETE"] as const) {
                expect((await instance.inject({ method, url: "/mcp/admin" })).statusCode).toBe(404);
            }
        });

        it("stays gone when an old configuration still holds app.adminTools", async () => {
            const { post } = setup({ adminTools: true });

            const response = await post("/mcp/admin", INITIALIZE);

            expect(response.statusCode).toBe(404);
        });
    });

    it("refuses GET and DELETE on /mcp: this server is stateless", async () => {
        const { instance } = setup();
        const url = "/mcp";

        for (const method of ["GET", "DELETE"] as const) {
            const response = await instance.inject({ method, url });

            expect(response.statusCode).toBe(405);
            expect(response.headers.allow).toBe("POST");
            expect(response.json().error.code).toBe(-32000);
        }
    });
});
