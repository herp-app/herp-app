import { describe, expect, it } from "@jest/globals";
import Fastify, { type FastifyInstance } from "fastify";
import type HerpApp from "herp-app";
import { wireRoutes } from "./wireRoutes.js";

/**
 * @file Specs of the listener boundary of the MCP Admin app: the endpoint is on the public listener
 * only, it wants the caller's api key headers, and with them it serves the admin tools (the read
 * ones, the write ones of the configuration, the content tools and the app docs tools) and the
 * server instructions.
 */

const JSON_POST = { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" } } as const;
const KEYS = { "x-herp-api-key": "made-up-key", "x-herp-api-secret": "made-up-secret" };
const INITIALIZE = {
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "spec", version: "1.0.0" } },
};

function setup() {
    const pub = Fastify();
    let coreRegistrations = 0;
    let connectionReads = 0;
    const app = {
        publicRoutes: (register: (instance: FastifyInstance) => void) => register(pub),
        routes: () => {
            coreRegistrations += 1;
        },
        configuration: {
            get: () => {
                connectionReads += 1;
                return { connection: { host: "127.0.0.1", port: 1, apiKey: "app-key", apiSecret: "app-secret" } };
            },
        },
        connector: { config: {} },
    } as unknown as HerpApp;

    wireRoutes(app);
    return { pub, coreRegistrations: () => coreRegistrations, connectionReads: () => connectionReads };
}

describe("wireRoutes", () => {
    it("puts nothing on the core-facing listener", () => {
        const { coreRegistrations } = setup();

        expect(coreRegistrations()).toBe(0);
    });

    it("answers 401 without the key headers and never reads the app's connection", async () => {
        const { pub, connectionReads } = setup();

        const response = await pub.inject({ ...JSON_POST, url: "/mcp", payload: JSON.stringify(INITIALIZE) });

        expect(response.statusCode).toBe(401);
        expect(response.json().error.message).toBe("Missing x-herp-api-key / x-herp-api-secret headers.");
        expect(connectionReads()).toBe(0);
    });

    it("answers 401 with only one of the two headers", async () => {
        const { pub } = setup();

        const response = await pub.inject({
            ...JSON_POST, url: "/mcp", headers: { ...JSON_POST.headers, "x-herp-api-key": "made-up-key" }, payload: JSON.stringify(INITIALIZE),
        });

        expect(response.statusCode).toBe(401);
    });

    it.each(["GET", "DELETE"] as const)("answers 405 to %s, the endpoint is stateless", async (method) => {
        const { pub } = setup();

        const response = await pub.inject({ method, url: "/mcp" });

        expect(response.statusCode).toBe(405);
    });

    it("has no other endpoint", async () => {
        const { pub } = setup();

        for (const url of ["/mcp/admin", "/api/mcp"]) {
            const response = await pub.inject({ ...JSON_POST, url, headers: { ...JSON_POST.headers, ...KEYS }, payload: JSON.stringify(INITIALIZE) });
            expect(response.statusCode).toBe(404);
        }
    });

    it("serves the admin server to a caller with key headers", async () => {
        const { pub } = setup();

        const response = await pub.inject({ ...JSON_POST, url: "/mcp", headers: { ...JSON_POST.headers, ...KEYS }, payload: JSON.stringify(INITIALIZE) });

        expect(response.statusCode).toBe(200);
        expect(response.json().result.serverInfo.name).toBe("herp-admin");
    });

    it("carries the server instructions in the initialize answer", async () => {
        const { pub } = setup();

        const response = await pub.inject({ ...JSON_POST, url: "/mcp", headers: { ...JSON_POST.headers, ...KEYS }, payload: JSON.stringify(INITIALIZE) });

        expect(response.json().result.instructions).toContain("get_config_schema");
        expect(response.json().result.capabilities.prompts).toBeDefined();
    });

    it("lists the read tools as read only and the write tools as writing", async () => {
        const { pub } = setup();

        const response = await pub.inject({
            ...JSON_POST, url: "/mcp", headers: { ...JSON_POST.headers, ...KEYS },
            payload: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
        });

        expect(response.statusCode).toBe(200);
        const tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }> = response.json().result.tools;
        const writeTools = ["create_config", "create_content", "delete_config", "update_config", "update_content"];
        expect(tools.map((tool) => tool.name).sort()).toEqual([
            "create_config", "create_content", "delete_config", "get_app_docs", "get_config", "get_config_schema", "get_content",
            "get_layout_element_schemas", "get_workflow_node_type", "list_apps", "list_config", "list_config_types", "list_content",
            "list_field_types", "list_widget_types", "list_workflow_node_types", "update_config", "update_content",
        ]);
        expect(tools.filter((tool) => tool.annotations?.readOnlyHint === true).map((tool) => tool.name).sort()).toEqual([
            "get_app_docs", "get_config", "get_config_schema", "get_content", "get_layout_element_schemas", "get_workflow_node_type",
            "list_apps", "list_config", "list_config_types", "list_content", "list_field_types", "list_widget_types", "list_workflow_node_types",
        ]);
        expect(tools.filter((tool) => tool.annotations?.readOnlyHint === false).map((tool) => tool.name).sort()).toEqual(writeTools);
        // An update of a record can empty a field or shorten a list, so it is marked destructive too.
        expect(tools.filter((tool) => tool.annotations?.destructiveHint === true).map((tool) => tool.name).sort()).toEqual(["delete_config", "update_content"]);
    });
});
