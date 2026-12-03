import { afterEach, describe, expect, it, jest } from "@jest/globals";
import Fastify from "fastify";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { handleMcpRequest, jsonRpcError, rejectStatefulMethods } from "./statelessHttp.js";

/**
 * @file Specs of the stateless HTTP handling: one exchange per POST on a fresh server, a 500
 * JSON-RPC error without the reason when the server throws, and 405 for GET and DELETE. On a real
 * port: a tool that runs longer than the request takes to read still answers, and a caller that
 * goes away aborts the running tool's signal. A caller that went away while the route was still
 * busy before the exchange gets no tool run, and the server closes.
 */

const MCP_HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };
const INITIALIZE = {
    jsonrpc: "2.0", id: 2, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "spec", version: "1.0.0" } },
};

function setup() {
    const servers: McpServer[] = [];
    const instance = Fastify();
    instance.post("/mcp", async (request, reply) => {
        const server = new McpServer({ name: "spec-server", version: "1.0.0" });
        servers.push(server);
        await handleMcpRequest(request, reply, server);
    });
    rejectStatefulMethods(instance, "/mcp");

    const post = (message: unknown, headers: Record<string, string> = MCP_HEADERS) => instance.inject({
        method: "POST", url: "/mcp", headers, payload: JSON.stringify(message),
    });
    return { instance, post, servers };
}

describe("jsonRpcError", () => {
    it("is a JSON-RPC error that belongs to no message", () => {
        expect(jsonRpcError("No.")).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: "No." }, id: null });
    });
});

describe("handleMcpRequest", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("answers one exchange as JSON, with no session", async () => {
        const { post } = setup();

        const response = await post(INITIALIZE);

        expect(response.statusCode).toBe(200);
        expect(response.headers["content-type"]).toContain("application/json");
        expect(response.headers["mcp-session-id"]).toBeUndefined();
        expect(response.json().result.serverInfo.name).toBe("spec-server");
    });

    it("needs no earlier request: every POST runs on its own server", async () => {
        const { post, servers } = setup();

        await post(INITIALIZE);
        const second = await post({ jsonrpc: "2.0", id: 3, method: "ping" });

        expect(second.statusCode).toBe(200);
        expect(second.json()).toEqual({ jsonrpc: "2.0", id: 3, result: {} });
        expect(servers).toHaveLength(2);
    });

    it("asks the client for the streamable accept header", async () => {
        const { post } = setup();

        const response = await post(INITIALIZE, { "content-type": "application/json", accept: "application/json" });

        expect(response.statusCode).toBe(406);
    });

    it("answers a 500 JSON-RPC error when the server throws, without the reason", async () => {
        jest.spyOn(McpServer.prototype, "connect").mockRejectedValue(new Error("made-up-secret went wrong"));
        const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
        const { post } = setup();

        const response = await post(INITIALIZE);

        expect(response.statusCode).toBe(500);
        expect(response.headers["content-type"]).toBe("application/json");
        expect(response.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: "Internal server error" }, id: null });
        expect(logged).toHaveBeenCalledWith("MCP request failed:", "made-up-secret went wrong");
    });
});

describe("rejectStatefulMethods", () => {
    it("answers GET and DELETE with 405 and names POST", async () => {
        const { instance } = setup();

        for (const method of ["GET", "DELETE"] as const) {
            const response = await instance.inject({ method, url: "/mcp" });

            expect(response.statusCode).toBe(405);
            expect(response.headers.allow).toBe("POST");
            expect(response.json().error.code).toBe(-32000);
        }
    });
});

describe("handleMcpRequest on a real port", () => {

    /** A server with one tool `wait` that answers after `delayMs`, or waits for its signal when there is none. */
    async function listening(delayMs?: number) {
        const signals: AbortSignal[] = [];
        let onReached: () => void = () => undefined;
        const reached = new Promise<void>((resolve) => { onReached = resolve; });
        // A handler that never ends must not hold the close of the spec's server.
        const instance = Fastify({ forceCloseConnections: true });
        instance.post("/mcp", async (request, reply) => {
            const server = new McpServer({ name: "spec-server", version: "1.0.0" });
            server.registerTool("wait", { description: "Waits" }, async (extra) => {
                signals.push(extra.signal);
                onReached();
                await new Promise<void>((resolve) => {
                    if (delayMs !== undefined) setTimeout(resolve, delayMs);
                    else extra.signal.addEventListener("abort", () => resolve());
                });
                return { content: [{ type: "text" as const, text: "done" }] };
            });
            await handleMcpRequest(request, reply, server);
        });
        await instance.listen({ port: 0, host: "127.0.0.1" });
        const address = instance.server.address();
        const port = typeof address === "object" && address ? address.port : 0;
        const call = (signal?: AbortSignal) => fetch(`http://127.0.0.1:${port}/mcp`, {
            method: "POST",
            headers: MCP_HEADERS,
            body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "wait", arguments: {} } }),
            signal,
        });
        return { instance, signals, reached, call };
    }

    it("answers a tool that runs longer than the request takes to read", async () => {
        const { instance, signals, call } = await listening(150);
        try {
            const response = await call();

            expect(response.status).toBe(200);
            const body = await response.json() as { result: { content: unknown } };
            expect(body.result.content).toEqual([{ type: "text", text: "done" }]);
            expect(signals[0].aborted).toBe(false);
        } finally {
            await instance.close();
        }
    });

    it("aborts the running tool's signal when the caller goes away", async () => {
        const { instance, signals, reached, call } = await listening();
        const caller = new AbortController();
        try {
            const calling = call(caller.signal).catch(() => undefined);
            await reached;
            await new Promise((resolve) => setTimeout(resolve, 50));
            expect(signals[0].aborted).toBe(false);
            caller.abort();
            await calling;

            await until(() => signals[0].aborted);
            expect(signals).toHaveLength(1);
        } finally {
            await instance.close();
        }
    });
});

describe("handleMcpRequest for a caller that left before it", () => {

    it("runs no tool and closes the server when the caller went away while the route was still busy", async () => {
        const signals: AbortSignal[] = [];
        const closed: McpServer[] = [];
        let onBusy: () => void = () => undefined;
        const busy = new Promise<void>((resolve) => { onBusy = resolve; });
        let handled = false;
        const instance = Fastify({ forceCloseConnections: true });
        instance.post("/mcp", async (request, reply) => {
            // The route's own work before the exchange (the mcp app loads and probes its tasks): the
            // caller goes away meanwhile, and its response closes before handleMcpRequest is called.
            const gone = new Promise<void>((resolve) => reply.raw.once("close", () => resolve()));
            onBusy();
            await gone;
            const server = new McpServer({ name: "spec-server", version: "1.0.0" });
            server.registerTool("wait", { description: "Waits" }, async (extra) => {
                signals.push(extra.signal);
                await new Promise<void>((resolve) => extra.signal.addEventListener("abort", () => resolve()));
                return { content: [{ type: "text" as const, text: "done" }] };
            });
            const close = server.close.bind(server);
            server.close = async () => {
                closed.push(server);
                await close();
            };
            await handleMcpRequest(request, reply, server);
            handled = true;
        });
        await instance.listen({ port: 0, host: "127.0.0.1" });
        const address = instance.server.address();
        const port = typeof address === "object" && address ? address.port : 0;
        const caller = new AbortController();
        try {
            const calling = fetch(`http://127.0.0.1:${port}/mcp`, {
                method: "POST",
                headers: MCP_HEADERS,
                body: JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "wait", arguments: {} } }),
                signal: caller.signal,
            }).catch(() => undefined);
            await busy;
            caller.abort();
            await calling;

            // Either the exchange is over, or a tool started that nobody waits for any more.
            await until(() => handled || signals.length > 0);
            // No tool ran.
            expect(signals.length).toBe(0);
            expect(closed.length).toBe(1);
        } finally {
            await instance.close();
        }
    });
});

async function until(condition: () => boolean): Promise<void> {
    for (let tries = 0; tries < 200; tries++) {
        if (condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error("condition never met");
}
