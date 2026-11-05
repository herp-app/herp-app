import type { FastifyInstance } from "fastify";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { UserTokenSource } from "herp-app";
import { runInTenant } from "herp-connect";
import type HerpConnect from "herp-connect";
import { tenantOf } from "herp-types/utils";
import { jsonRpcError, rejectStatefulMethods } from "./mcpRoutes.js";
import { buildUserServer } from "./mcpServers.js";
import type { IAiTask } from "./taskRegistry.js";
import { UserTokenRefused, visibleTaskHids } from "./taskVisibility.js";

/**
 * @file POST /api/mcp, the MCP endpoint for herp's own apps. It is reached through the core's proxy
 * and runs as the calling user on the user token the core forwards, with no fallback to key headers
 * or the app's identity. Each message names the tasks it is about, so only those become tools; a
 * tool list hides what the user may not read, and a tool's run is left to the user's rights.
 */

/** Contract with the AI app's client: the tasks a message is about, as hids in `params._meta`. */
export const SELECTED_TASKS_META = "app.herp.mcp/tasks";

const NO_USER_TOKEN = "No user token: update the MCP Server app so it may act as the user.";

// The answer is JSON either way (enableJsonResponse); herp-connect's REST client cannot set the
// accept header the transport insists on, and this route is reached only through the core.
const TRANSPORT_HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

export interface IUserMcpHost {
    userConnector(source: UserTokenSource): HerpConnect | undefined;
    loadTasks(): Promise<IAiTask[]>;
}

/** The task hids a message selects: the string entries of its `_meta` list, none when there is no list. */
function selectedOf(body: unknown): string[] {
    const selected = (body as { params?: { _meta?: Record<string, unknown> } } | null | undefined)?.params?._meta?.[SELECTED_TASKS_META];
    return Array.isArray(selected) ? selected.filter((hid): hid is string => typeof hid === "string") : [];
}

function isToolsList(body: unknown): boolean {
    return (body as { method?: unknown } | null | undefined)?.method === "tools/list";
}

async function answerMcp(server: McpServer, body: unknown): Promise<{ status: number; contentType: string; text: string }> {
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
        const response = await transport.handleRequest(
            new Request("http://herp-app-mcp/api/mcp", { method: "POST", headers: TRANSPORT_HEADERS }),
            { parsedBody: body },
        );
        return { status: response.status, contentType: response.headers.get("content-type") ?? "application/json", text: await response.text() };
    } finally {
        await transport.close();
        await server.close();
    }
}

export function registerUserMcpRoute(instance: FastifyInstance, host: IUserMcpHost): void {
    instance.post("/api/mcp", async (request, reply) => {
        if (Array.isArray(request.body)) return reply.status(400).send(jsonRpcError("Batches are not supported."));

        const connector = host.userConnector(request);
        if (!connector) return reply.status(401).send(jsonRpcError(NO_USER_TOKEN));

        return runInTenant(tenantOf(request.headers), async () => {
            try {
                const selected = selectedOf(request.body);
                const tasks = (await host.loadTasks()).filter((task) => selected.includes(task._hid));
                const visible = isToolsList(request.body) ? await visibleTaskHids(tasks, connector) : undefined;
                const answer = await answerMcp(buildUserServer(tasks, connector, visible), request.body);
                return reply.status(answer.status).type(answer.contentType).send(answer.text);
            } catch (error) {
                if (error instanceof UserTokenRefused) return reply.status(401).send(jsonRpcError(error.message));
                console.error("MCP request failed:", error instanceof Error ? error.message : String(error));
                return reply.status(500).send(jsonRpcError("Internal server error"));
            }
        });
    });

    rejectStatefulMethods(instance, "/api/mcp");
}
