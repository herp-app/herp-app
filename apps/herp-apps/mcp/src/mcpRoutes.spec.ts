import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import Fastify from "fastify";
import type HerpApp from "herp-app";
import HerpConnect from "herp-connect";
import type { IMcpAppConfiguration } from "./index.js";
import { registerMcpRoutes } from "./mcpRoutes.js";
import type { IAiTask } from "./taskRegistry.js";

/**
 * @file Specs of the public MCP endpoints, which keep what outside clients rely on: key headers
 * only, every task in the list without a probe, the admin gate, the stateless refusals. The real
 * connector is built from the headers; its content client is replaced, so nothing leaves the process.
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

function setup(options: { tasks?: IAiTask[]; adminTools?: boolean } = {}) {
    const loads = jest.fn(async () => options.tasks ?? [task("first"), task("second")]);
    const app = {
        configuration: {
            get: () => ({
                connection: { host: "http://core.invalid", port: 1, routePrefix: "/api" },
                app: { adminTools: options.adminTools },
            }),
        },
        connector: { config: {} },
    } as unknown as HerpApp<IMcpAppConfiguration>;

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
    const listHidsRaw = jest.fn();
    const listRaw = jest.fn(async () => ({ data: [{ _hid: "Content__crm__customers.1" }], length: 1 }));
    let content: ReturnType<typeof spyOnContent>;

    function spyOnContent() {
        return jest.spyOn(HerpConnect.prototype, "content", "get")
            .mockReturnValue({ listHidsRaw, listRaw } as unknown as HerpConnect["content"]);
    }

    beforeEach(() => {
        content = spyOnContent();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe("POST /mcp", () => {

        it("lists every task for key headers, without a probe", async () => {
            const { post } = setup();

            const response = await post("/mcp", TOOLS_LIST);

            expect(response.statusCode).toBe(200);
            expect(response.json().result.tools.map((tool: { name: string }) => tool.name)).toEqual(["first", "second"]);
            expect(listHidsRaw).not.toHaveBeenCalled();
            expect(content).not.toHaveBeenCalled();
        });

        it("runs a tool with the caller's key pair", async () => {
            const { post } = setup();

            const response = await post("/mcp", { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "first", arguments: { number: "7" } } });

            expect(response.json().result.isError).toBeUndefined();
            expect(listRaw).toHaveBeenCalledTimes(1);
            expect((content.mock.contexts[0] as HerpConnect).config).toMatchObject({ apiKey: "made-up-key", apiSecret: "made-up-secret" });
        });

        it("answers instead of failing when two tasks share a name", async () => {
            const { post } = setup({ tasks: [task("find", { description: "First." }), task("find", { description: "Second." })] });

            const response = await post("/mcp", TOOLS_LIST);

            expect(response.statusCode).toBe(200);
            expect(response.json().result.tools).toHaveLength(1);
            expect(response.json().result.tools[0].description).toContain("First.");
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

    describe("POST /mcp/admin", () => {

        it("is closed unless the operator enables it, key headers or not", async () => {
            for (const adminTools of [undefined, false]) {
                const { post } = setup({ adminTools });

                const response = await post("/mcp/admin", INITIALIZE);

                expect(response.statusCode).toBe(403);
                expect(response.json().error.message).toContain("The admin toolset is disabled");
            }
        });

        it("wants key headers once enabled, a user token does not do", async () => {
            const { post } = setup({ adminTools: true });

            const response = await post("/mcp/admin", INITIALIZE, { "x-herp-user-token": "made-up-token" });

            expect(response.statusCode).toBe(401);
            expect(response.json().error.message).toBe(MISSING_KEYS);
        });

        it("answers as the admin server once enabled", async () => {
            const { post } = setup({ adminTools: true });

            const response = await post("/mcp/admin", INITIALIZE);

            expect(response.statusCode).toBe(200);
            expect(response.json().result.serverInfo.name).toBe("herp-admin");
        });
    });

    it.each(["/mcp", "/mcp/admin"])("refuses GET and DELETE on %s: this server is stateless", async (url) => {
        const { instance } = setup();

        for (const method of ["GET", "DELETE"] as const) {
            const response = await instance.inject({ method, url });

            expect(response.statusCode).toBe(405);
            expect(response.headers.allow).toBe("POST");
            expect(response.json().error.code).toBe(-32000);
        }
    });
});
