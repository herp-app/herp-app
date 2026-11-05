import { describe, expect, it } from "@jest/globals";
import Fastify, { type FastifyInstance } from "fastify";
import type HerpApp from "herp-app";
import type { UserTokenSource } from "herp-app";
import type HerpConnect from "herp-connect";
import { APP_USER_TOKEN_HEADER, userTokenOf } from "herp-types/utils";
import type { IMcpAppConfiguration } from "./index.js";
import { SELECTED_TASKS_META } from "./userMcpRoute.js";
import { wireRoutes } from "./wireRoutes.js";

/**
 * @file Specs of the listener boundary: the user-token route is not on the public listener, and the
 * key-header routes are not on the core-facing one. Two instances stand for the two listeners.
 */

const JSON_POST = { method: "POST", headers: { "content-type": "application/json" } } as const;
const INITIALIZE = {
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "spec", version: "1.0.0" } },
};

function setup() {
    const pub = Fastify();
    const core = Fastify();
    const loads: number[] = [];
    const app = {
        publicRoutes: (register: (instance: FastifyInstance) => void) => register(pub),
        routes: (register: (instance: FastifyInstance) => void) => register(core),
        userConnector: (source: UserTokenSource) => ("headers" in source && userTokenOf(source.headers) ? ({} as unknown as HerpConnect) : undefined),
    } as unknown as HerpApp<IMcpAppConfiguration>;

    wireRoutes(app, {
        loadEnabled: async () => {
            loads.push(1);
            return [];
        },
    });
    return { pub, core, loads };
}

describe("wireRoutes", () => {

    it("keeps the user-token route off the public listener", async () => {
        const { pub } = setup();

        const response = await pub.inject({
            ...JSON_POST,
            url: "/api/mcp",
            headers: { ...JSON_POST.headers, [APP_USER_TOKEN_HEADER]: "made-up-token" },
            payload: JSON.stringify(INITIALIZE),
        });

        expect(response.statusCode).toBe(404);
    });

    it.each(["/mcp", "/mcp/admin"])("keeps %s off the core-facing listener", async (url) => {
        const { core } = setup();

        const response = await core.inject({
            ...JSON_POST,
            url,
            headers: { ...JSON_POST.headers, "x-herp-api-key": "made-up-key", "x-herp-api-secret": "made-up-secret" },
            payload: JSON.stringify(INITIALIZE),
        });

        expect(response.statusCode).toBe(404);
    });

    it("serves the key-header route on the public listener", async () => {
        const { pub } = setup();

        const response = await pub.inject({ ...JSON_POST, url: "/mcp", payload: JSON.stringify(INITIALIZE) });

        expect(response.statusCode).toBe(401);
        expect(response.json().error.message).toBe("Missing x-herp-api-key / x-herp-api-secret headers.");
    });

    it("serves the user-token route on the core-facing listener, refusing a request without a token", async () => {
        const { core, loads } = setup();

        const response = await core.inject({ ...JSON_POST, url: "/api/mcp", payload: JSON.stringify(INITIALIZE) });

        expect(response.statusCode).toBe(401);
        expect(response.json().error.message).toBe("No user token: update the MCP Server app so it may act as the user.");
        expect(loads).toEqual([]);
    });

    it("hands the core-facing route the task registry", async () => {
        const { core, loads } = setup();

        const response = await core.inject({
            ...JSON_POST,
            url: "/api/mcp",
            headers: { ...JSON_POST.headers, [APP_USER_TOKEN_HEADER]: "made-up-token" },
            payload: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: { _meta: { [SELECTED_TASKS_META]: [] } } }),
        });

        expect(response.statusCode).toBe(200);
        expect(loads).toEqual([1]);
    });
});
