import type { FastifyInstance } from "fastify";
import { registerKeyHeaderRoute, type IApiTarget } from "herp-mcp";
import type HerpApp from "herp-app";
import type { ITaskRegistry } from "./taskRegistry.js";
import { buildUserServer } from "./mcpServers.js";
import { visibleTaskHids } from "./taskVisibility.js";

/**
 * @file The MCP endpoint for outside clients, POST /mcp on the public listener: stateless Streamable HTTP, authenticated by the caller's api key headers. A user token means
 * nothing here. A tool list on /mcp hides the tasks the key's user may not read or start, and a key
 * the core refuses at such a probe answers 401. A tool's run is left to the caller's rights. The
 * key header route, the stateless handling and the error shape come from herp-mcp. The tool list
 * check lives here, and the core-facing route shares it. The tools for administrators are not here,
 * they are in the mcp-admin app.
 */

/** Whether the message asks for the tool list, also as one message of a batch. */
export function isToolsList(body: unknown): boolean {
    if (Array.isArray(body)) return body.some((message) => isToolsList(message));
    return (body as { method?: unknown } | null | undefined)?.method === "tools/list";
}

/**
 * The api target of the app's own connection. connector.config carries the env overrides a managed
 * container gets, so it wins over the stored connection.
 */
function apiTargetOf(app: HerpApp): IApiTarget {
    return { ...app.configuration.get().connection, ...app.connector.config };
}

export function registerMcpRoutes(instance: FastifyInstance, app: HerpApp, tasks: ITaskRegistry): void {
    // The server is built before the reply is taken over, so a key the core refuses at a probe can
    // still answer 401. The public listener runs outside a tenant scope: tasks and probes use the
    // default tenant, as tool calls do.
    registerKeyHeaderRoute(instance, "/mcp", () => apiTargetOf(app), async (connector, request) => {
        const enabled = await tasks.loadEnabled();
        const visible = isToolsList(request.body) ? await visibleTaskHids(enabled, connector, "key") : undefined;
        return buildUserServer(enabled, connector, visible);
    });
}
