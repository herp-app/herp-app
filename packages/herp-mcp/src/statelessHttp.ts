import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

/**
 * @file Stateless Streamable HTTP for the MCP endpoints of herp apps: one complete MCP exchange per
 * POST on a fresh server and transport, the JSON-RPC error shape of every refusal, and the 405
 * answers for the methods a stateless endpoint does not have. A caller that goes away ends the
 * exchange: its server closes, which aborts the signal of a running tool. A caller that went away
 * before the exchange started (while the route was still busy) gets no exchange at all; the check
 * for that is shared with the other MCP routes.
 */

/** The JSON-RPC error body of a refusal that belongs to no message. */
export function jsonRpcError(message: string) {
    return { jsonrpc: "2.0", error: { code: -32000, message }, id: null };
}

/**
 * Stateless Streamable HTTP: every POST carries a complete MCP exchange, so a
 * fresh server/transport pair per request is enough — and it makes the tool
 * list per-caller for free. The reply is hijacked, so every refusal with its
 * own status must be sent before this call. A server that throws answers a 500
 * JSON-RPC error without the reason. When the caller goes away, the server closes and a tool that
 * still runs sees its signal abort. When the caller is already gone, the server closes at once and
 * no message is handled.
 */
export async function handleMcpRequest(request: FastifyRequest, reply: FastifyReply, server: McpServer): Promise<void> {
    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
    });

    reply.hijack();
    const closeExchange = () => {
        void transport.close();
        void server.close();
    };
    // A caller that went away while the route was still busy (loading and probing its tasks) closed
    // the response before this listener could hear it: nothing is left to answer, so nothing runs.
    if (isCallerGone(reply.raw)) {
        closeExchange();
        return;
    }
    // The response closes when it is sent or when the caller goes away. The request is no sign of
    // that: Node closes it as soon as its body is read, which would end the exchange before it ran.
    // Closing the server aborts the signal of a tool that still runs, so its calls end too.
    reply.raw.on("close", closeExchange);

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

/**
 * Whether the caller of a response is already gone: the response was closed without having been
 * ended. A response sent to the end is no caller gone.
 */
export function isCallerGone(raw: { destroyed: boolean; writableEnded: boolean }): boolean {
    return raw.destroyed && !raw.writableEnded;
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
