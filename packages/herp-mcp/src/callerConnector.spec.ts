import { afterEach, describe, expect, it, jest } from "@jest/globals";
import Fastify, { type FastifyRequest } from "fastify";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import HerpConnect from "herp-connect";
import {
    API_KEY_HEADER, API_SECRET_HEADER, CallerRefused, MISSING_KEY_HEADERS, callerConnector, registerKeyHeaderRoute, type IApiTarget,
} from "./callerConnector.js";

/**
 * @file Specs of the key header caller and its route: the connector carries the caller's key pair
 * on the app's api target, the route answers 401 without the headers and for a refused caller,
 * takes no user token and refuses GET and DELETE. No connector is ever used, so nothing leaves the
 * process.
 */

const TARGET: IApiTarget = { host: "http://core.invalid", port: 1, routePrefix: "/api" };
const MCP_HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };
const KEY_HEADERS = { [API_KEY_HEADER]: "made-up-key", [API_SECRET_HEADER]: "made-up-secret" };
const INITIALIZE = {
    jsonrpc: "2.0", id: 2, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "spec", version: "1.0.0" } },
};

describe("callerConnector", () => {
    it("names the two headers", () => {
        expect([API_KEY_HEADER, API_SECRET_HEADER]).toEqual(["x-herp-api-key", "x-herp-api-secret"]);
        expect(MISSING_KEY_HEADERS).toBe("Missing x-herp-api-key / x-herp-api-secret headers.");
    });

    it("builds a connector on the api target with the caller's key pair", () => {
        const connector = callerConnector(TARGET, KEY_HEADERS);

        expect(connector).toBeInstanceOf(HerpConnect);
        expect(connector?.config).toEqual({ host: "http://core.invalid", port: 1, routePrefix: "/api", apiKey: "made-up-key", apiSecret: "made-up-secret" });
    });

    it("takes nothing else of the target into the connector", () => {
        const target = { ...TARGET, apiKey: "app-key", apiSecret: "app-secret", extra: true };

        expect(callerConnector(target, KEY_HEADERS)?.config).toEqual({ ...TARGET, apiKey: "made-up-key", apiSecret: "made-up-secret" });
    });

    it("asks a target given as a function only once the key pair is there", () => {
        const target = jest.fn(() => TARGET);

        expect(callerConnector(target, {})).toBeUndefined();
        expect(target).not.toHaveBeenCalled();
        expect(callerConnector(target, KEY_HEADERS)?.config).toEqual({ ...TARGET, apiKey: "made-up-key", apiSecret: "made-up-secret" });
        expect(target).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["no header", {}],
        ["no secret", { [API_KEY_HEADER]: "made-up-key" }],
        ["no key", { [API_SECRET_HEADER]: "made-up-secret" }],
        ["an empty key", { [API_KEY_HEADER]: "", [API_SECRET_HEADER]: "made-up-secret" }],
        ["an empty secret", { [API_KEY_HEADER]: "made-up-key", [API_SECRET_HEADER]: "" }],
        ["a header sent twice", { [API_KEY_HEADER]: ["made-up-key", "other"], [API_SECRET_HEADER]: "made-up-secret" }],
        ["only a user token", { "x-herp-user-token": "made-up-token" }],
    ])("gives nothing for %s", (_case, headers) => {
        expect(callerConnector(TARGET, headers)).toBeUndefined();
    });
});

describe("registerKeyHeaderRoute", () => {
    function setup(build?: (connector: HerpConnect, request: FastifyRequest) => McpServer | Promise<McpServer>) {
        const target = jest.fn(() => TARGET);
        const buildServer = jest.fn(build ?? (() => new McpServer({ name: "spec-server", version: "1.0.0" })));
        const instance = Fastify();
        registerKeyHeaderRoute(instance, "/mcp", target, buildServer);

        const post = (headers: Record<string, string> = KEY_HEADERS) => instance.inject({
            method: "POST", url: "/mcp", headers: { ...MCP_HEADERS, ...headers }, payload: JSON.stringify(INITIALIZE),
        });
        return { instance, post, target, buildServer };
    }

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("answers on the server built for the caller's connector and request", async () => {
        const { post, buildServer, target } = setup();

        const response = await post();

        expect(response.statusCode).toBe(200);
        expect(response.json().result.serverInfo.name).toBe("spec-server");
        expect(buildServer).toHaveBeenCalledTimes(1);
        const [connector, request] = buildServer.mock.calls[0];
        expect(connector.config).toEqual({ ...TARGET, apiKey: "made-up-key", apiSecret: "made-up-secret" });
        expect(request.body).toEqual(INITIALIZE);
        expect(target).toHaveBeenCalledTimes(1);
    });

    it("waits for a server that is built later", async () => {
        const { post } = setup(async () => new McpServer({ name: "late-server", version: "1.0.0" }));

        expect((await post()).json().result.serverInfo.name).toBe("late-server");
    });

    it("answers 401 without key headers and builds no server, a user token does not do", async () => {
        const { post, buildServer, target } = setup();

        const response = await post({ "x-herp-user-token": "made-up-token" });

        expect(response.statusCode).toBe(401);
        expect(response.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: MISSING_KEY_HEADERS }, id: null });
        expect(buildServer).not.toHaveBeenCalled();
        // An app whose connection is not readable yet still answers 401, not a failure.
        expect(target).not.toHaveBeenCalled();
    });

    it("answers 401 with the refusal's text for a refused caller", async () => {
        const { post } = setup(async () => {
            throw new CallerRefused("herp refused the api key: unknown-api-key.");
        });

        const response = await post();

        expect(response.statusCode).toBe(401);
        expect(response.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: "herp refused the api key: unknown-api-key." }, id: null });
    });

    it("leaves another error of the build to Fastify, as a plain 500", async () => {
        const { post } = setup(() => {
            throw new Error("load failed");
        });

        const response = await post();

        expect(response.statusCode).toBe(500);
        expect(response.json().jsonrpc).toBeUndefined();
    });

    it("refuses GET and DELETE: the endpoint is stateless", async () => {
        const { instance } = setup();

        for (const method of ["GET", "DELETE"] as const) {
            const response = await instance.inject({ method, url: "/mcp" });

            expect(response.statusCode).toBe(405);
            expect(response.headers.allow).toBe("POST");
        }
    });
});
