import type { FastifyInstance } from "fastify";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { UserTokenSource } from "herp-app";
import { runInTenant } from "herp-connect";
import type HerpConnect from "herp-connect";
import { tenantOf } from "herp-types/utils";
import { CallerRefused, isCallerGone, jsonRpcError, rejectStatefulMethods } from "herp-mcp";
import { isToolsList } from "./mcpRoutes.js";
import { buildUserServer } from "./mcpServers.js";
import { isWriteTask, type IAiTask } from "./taskRegistry.js";
import { visibleTaskHids } from "./taskVisibility.js";

/**
 * @file POST /api/mcp, the MCP endpoint for herp's own apps. It is reached through the core's proxy
 * and runs as the calling user on the user token the core forwards, with no fallback to key headers
 * or the app's identity. Each message names the tasks it is about, so only those become tools; a
 * tool list hides what the user may not read, and a tool's run is left to the user's rights. Tasks
 * of a write kind are no tools here until the AI chat asks the user before a write; outside clients
 * get them on POST /mcp. The error shape, the stateless refusals and the refused caller come from
 * herp-mcp. A caller that goes away (its connection closes before the answer) ends the exchange:
 * the server closes, which aborts the signal of a running tool and with it the tool's core calls. A
 * caller that went away before the route ran gets no tool run at all. A write the core already
 * received is not undone. The core's app proxy must close its own call to
 * this route for that to happen when the AI app gives up.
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

/** Resolves when `signal` fires; never before. */
function abortOf(signal: AbortSignal): Promise<undefined> {
    return new Promise((resolve) => {
        if (signal.aborted) return resolve(undefined);
        signal.addEventListener("abort", () => resolve(undefined), { once: true });
    });
}

/**
 * The answer of one MCP exchange, or nothing when `gone` fires first. The server closes either way,
 * which aborts the signal of a tool that still runs; the JSON answer of a closed transport would
 * never come, so the exchange does not wait for it.
 */
async function answerMcp(server: McpServer, body: unknown, gone: AbortSignal): Promise<{ status: number; contentType: string; text: string } | undefined> {
    // Gone before the exchange started: no tool is run for nobody.
    if (gone.aborted) return undefined;
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
        const response = await Promise.race([
            transport.handleRequest(
                new Request("http://herp-app-mcp/api/mcp", { method: "POST", headers: TRANSPORT_HEADERS }),
                { parsedBody: body },
            ),
            abortOf(gone),
        ]);
        if (!response) return undefined;
        return { status: response.status, contentType: response.headers.get("content-type") ?? "application/json", text: await response.text() };
    } finally {
        await transport.close();
        await server.close();
    }
}

/**
 * Fires when the caller goes away before its answer is sent. A caller that went away before the
 * route ran (while the app was busy with its hooks or the body) closed the response before this
 * listener could hear it, so the signal fires at once.
 */
function callerGone(raw: { destroyed: boolean; writableEnded: boolean; once(event: "close", listener: () => void): unknown }): AbortSignal {
    const controller = new AbortController();
    if (isCallerGone(raw)) {
        controller.abort();
        return controller.signal;
    }
    // The response, not the request: Node closes the request as soon as its body is read.
    raw.once("close", () => {
        if (!raw.writableEnded) controller.abort();
    });
    return controller.signal;
}

export function registerUserMcpRoute(instance: FastifyInstance, host: IUserMcpHost): void {
    instance.post("/api/mcp", async (request, reply) => {
        if (Array.isArray(request.body)) return reply.status(400).send(jsonRpcError("Batches are not supported."));

        const connector = host.userConnector(request);
        if (!connector) return reply.status(401).send(jsonRpcError(NO_USER_TOKEN));

        const gone = callerGone(reply.raw);
        // Nobody reads an answer any more: 499, as proxies log a caller that went away.
        const goneAnswer = () => reply.status(499).send(jsonRpcError("The caller went away."));
        // Gone before the route ran: no task is loaded and no tool runs.
        if (gone.aborted) return goneAnswer();
        return runInTenant(tenantOf(request.headers), async () => {
            try {
                const selected = selectedOf(request.body);
                // Read kinds only: the AI chat's tool loop has no confirm step for a write yet.
                const tasks = (await host.loadTasks()).filter((task) => selected.includes(task._hid) && !isWriteTask(task));
                const visible = isToolsList(request.body) ? await visibleTaskHids(tasks, connector) : undefined;
                const answer = await answerMcp(buildUserServer(tasks, connector, visible), request.body, gone);
                if (!answer) return goneAnswer();
                return reply.status(answer.status).type(answer.contentType).send(answer.text);
            } catch (error) {
                if (error instanceof CallerRefused) return reply.status(401).send(jsonRpcError(error.message));
                console.error("MCP request failed:", error instanceof Error ? error.message : String(error));
                return reply.status(500).send(jsonRpcError("Internal server error"));
            }
        });
    });

    rejectStatefulMethods(instance, "/api/mcp");
}
