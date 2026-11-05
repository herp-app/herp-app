import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import HerpConnect from "herp-connect";
import type HerpApp from "herp-app";
import type { IMcpAppConfiguration } from "./index.js";
import type { ITaskRegistry } from "./taskRegistry.js";
import { buildAdminServer, buildUserServer } from "./mcpServers.js";

/**
 * @file The MCP endpoints for outside clients, POST /mcp and POST /mcp/admin on the public listener:
 * stateless Streamable HTTP, authenticated by the caller's api key headers. A user token means
 * nothing here. Also the error shape and the stateless refusals the core-facing route shares.
 */

// No MCP client can compute herp's HMAC request signatures, so callers hand
// over their key pair and the app signs on their behalf — content access
// always happens with the caller's permissions, never the app's.
const API_KEY_HEADER = "x-herp-api-key";
const API_SECRET_HEADER = "x-herp-api-secret";

export function jsonRpcError(message: string) {
    return { jsonrpc: "2.0", error: { code: -32000, message }, id: null };
}

function callerConnector(app: HerpApp<IMcpAppConfiguration>, request: FastifyRequest): HerpConnect | undefined {
    const apiKey = request.headers[API_KEY_HEADER];
    const apiSecret = request.headers[API_SECRET_HEADER];
    if (typeof apiKey !== "string" || typeof apiSecret !== "string" || !apiKey || !apiSecret) {
        return undefined;
    }

    // Same api target as the app's own connection (connector.config carries the
    // env overrides a managed container gets), the caller's identity.
    const { host, port, routePrefix } = { ...app.configuration.get().connection, ...app.connector.config };
    return new HerpConnect({ host, port, routePrefix, apiKey, apiSecret }, { cache: { enabled: false } });
}

/**
 * Stateless Streamable HTTP: every POST carries a complete MCP exchange, so a
 * fresh server/transport pair per request is enough — and it makes the tool
 * list per-caller for free.
 */
async function handleMcpRequest(request: FastifyRequest, reply: FastifyReply, server: McpServer): Promise<void> {
    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
    });

    reply.hijack();
    request.raw.on("close", () => {
        void transport.close();
        void server.close();
    });

    try {
        await server.connect(transport);
        await transport.handleRequest(request.raw, reply.raw, request.body);
    } catch (error) {
        console.error("MCP request failed:", error instanceof Error ? error.message : String(error));
        if (!reply.raw.headersSent) {
            reply.raw.writeHead(500, { "content-type": "application/json" });
            reply.raw.end(JSON.stringify(jsonRpcError("Internal server error")));
        } else {
            reply.raw.end();
        }
    }
}

/** Stateless mode: no SSE stream to resume, no session to delete. */
export function rejectStatefulMethods(instance: FastifyInstance, path: string): void {
    instance.get(path, async (_request, reply) => {
        reply.status(405).header("allow", "POST").send(jsonRpcError("Method not allowed. This server is stateless — use POST."));
    });
    instance.delete(path, async (_request, reply) => {
        reply.status(405).header("allow", "POST").send(jsonRpcError("Method not allowed. This server is stateless — use POST."));
    });
}

export function registerMcpRoutes(instance: FastifyInstance, app: HerpApp<IMcpAppConfiguration>, tasks: ITaskRegistry): void {
    instance.post("/mcp", async (request, reply) => {
        const connector = callerConnector(app, request);
        if (!connector) {
            reply.status(401).send(jsonRpcError(`Missing ${API_KEY_HEADER} / ${API_SECRET_HEADER} headers.`));
            return;
        }

        await handleMcpRequest(request, reply, buildUserServer(await tasks.loadEnabled(), connector));
    });

    instance.post("/mcp/admin", async (request, reply) => {
        if (app.configuration.get().app?.adminTools !== true) {
            reply.status(403).send(jsonRpcError("The admin toolset is disabled. Set app.adminTools to true in the app configuration to enable it."));
            return;
        }

        const connector = callerConnector(app, request);
        if (!connector) {
            reply.status(401).send(jsonRpcError(`Missing ${API_KEY_HEADER} / ${API_SECRET_HEADER} headers.`));
            return;
        }

        await handleMcpRequest(request, reply, buildAdminServer(connector));
    });

    rejectStatefulMethods(instance, "/mcp");
    rejectStatefulMethods(instance, "/mcp/admin");
}
