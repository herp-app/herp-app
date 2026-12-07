import { dynamicTool, jsonSchema } from "ai";
import type { ToolSet } from "ai";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import type { ContentBlock, JSONRPCMessage, Tool } from "@modelcontextprotocol/sdk/types.js";
import type { JsonSchema } from "../structured/outputSchema.js";

/**
 * @file The AI app's client of the MCP Server app: the official MCP client over the REST client the
 * caller hands in (`connector.asUser(token).appApi(MCP_APP_NAME)`), so every message is signed,
 * carries the user token and reaches the app's `POST /api/mcp` through the core's proxy. One client
 * per node call. The node's tasks are named on every list and call, and each tool becomes an AI SDK
 * tool whose answer the model reads as text, a tool's error included. A refused POST always surfaces
 * as a new error from its status and reason text: the axios error holds the token and the signature
 * in `config.headers`, so it is never logged, chained or passed on. Cancels are not sent, since the
 * stateless route cannot match them to a call; a cancel aborts the HTTP call of its request instead,
 * and an app that never answers fails as unreachable. A caller that gives up (a chat turn that is
 * stopped, a node whose budget ends) passes a signal that ends `initialize`, the tool list and a
 * tool call in flight at once, down to its HTTP call. Each request gets a signal of its own that
 * follows the caller's and lets go of it when the request ends, so nothing of a finished run stays
 * on a long-lived signal.
 * A missing app fails with the typed `McpAppMissing`, so the chat can go on without tools, and a
 * toolset names each tool's title for the tool lines a chat shows.
 */

export const MCP_APP_NAME = "mcp.herp.app";
/** Contract with the mcp app's POST /api/mcp: the tasks a tools/list or tools/call is about. */
export const SELECTED_TASKS_META = "app.herp.mcp/tasks";

/** What OpenAI and Anthropic accept; one name outside it would fail the whole request there. */
const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;
/** Per toolset: a bound for a model that calls many tools in one step. */
const MAX_TOOL_CALLS = 50;

/** The slice of `connector.asUser(token).appApi(name)` this client needs (mockable in specs). */
export interface IMcpApi {
    post<T>(path: string, content: unknown, options?: { signal?: AbortSignal }): Promise<{ data: T }>;
}

export interface IMcpToolset {
    tools: ToolSet;
    /** The title of each tool by its name, as a user reads it; the name where a tool has no title. */
    titles: ReadonlyMap<string, string>;
    close(): Promise<void>;
}

/** The MCP Server app is not installed, or too old to have the route. */
export class McpAppMissing extends Error {
    constructor() {
        super("The MCP Server app is not installed, or older than 1.2.0.");
        this.name = "McpAppMissing";
    }
}

/** Why the mcp app or the core refused a POST, as a new error: nothing of `error` but status and reason text. */
function refusalOf(error: unknown): Error {
    const response = (error as { response?: { status?: number; data?: unknown } } | null | undefined)?.response;
    const status = response?.status;
    if (status === 404) return new McpAppMissing();
    if (status === undefined) return new Error("The MCP Server app cannot be reached or failed (no response).");
    if (status >= 500) return new Error(`The MCP Server app cannot be reached or failed (HTTP ${status}).`);

    const data = (response?.data ?? {}) as { reason?: unknown; message?: unknown; error?: { message?: unknown } };
    // A reason comes from the core: a `delegated-` one is about the token, any other about the AI app's own call.
    if (typeof data.reason === "string" && data.reason !== "") {
        return new Error(data.reason.startsWith("delegated-")
            ? `herp refused the user token: ${data.reason}.`
            : `herp refused the AI app's call: ${data.reason}.`);
    }
    const message = [data.error?.message, data.message].find((text): text is string => typeof text === "string" && text !== "");
    return new Error(message ?? `The MCP Server app refused the call (HTTP ${status}).`);
}

/**
 * One POST per message but a cancel, its answer delivered right away: the route is stateless and has
 * no stream. A cancel is not sent, since the route cannot match it to a call; it aborts the POST of
 * the request it names instead, and a close aborts every POST in flight. The route sees its caller go
 * away and aborts what the call does in herp.
 */
export class RestMcpTransport implements Transport {
    onclose?: () => void;
    onerror?: (error: Error) => void;
    onmessage?: Transport["onmessage"];

    /** The POST of each request still in flight, by its JSON-RPC id. */
    private readonly inFlight = new Map<string | number, AbortController>();

    constructor(private readonly api: IMcpApi) {}

    async start(): Promise<void> {}

    async close(): Promise<void> {
        for (const controller of this.inFlight.values()) controller.abort();
        this.inFlight.clear();
        this.onclose?.();
    }

    async send(message: JSONRPCMessage): Promise<void> {
        if ("method" in message && message.method === "notifications/cancelled") {
            const requestId = (message.params as { requestId?: unknown } | undefined)?.requestId;
            if (typeof requestId === "string" || typeof requestId === "number") this.inFlight.get(requestId)?.abort();
            return;
        }
        const id = "id" in message && "method" in message ? message.id : undefined;
        const controller = new AbortController();
        if (id !== undefined) this.inFlight.set(id, controller);
        let data: unknown;
        try {
            ({ data } = await this.api.post<unknown>("/mcp", message, { signal: controller.signal }));
        } catch (error) {
            // The caller gave up on this request and the SDK has already ended it.
            if (controller.signal.aborted) return;
            throw refusalOf(error);
        } finally {
            if (id !== undefined && this.inFlight.get(id) === controller) this.inFlight.delete(id);
        }
        // A notification answers 202 without a body.
        for (const answer of Array.isArray(data) ? data : data ? [data] : []) {
            this.onmessage?.(answer as JSONRPCMessage);
        }
    }
}

/**
 * The links from a caller's signal to the signals of the SDK requests it ends. The SDK adds a
 * listener to the signal of every request and never takes it off. On the caller's signal (the
 * node's budget of almost five minutes) those listeners would keep the client and its tools in
 * memory long after the run. So each request runs on a signal of its own that follows the caller's,
 * and the link goes when the request ends or the toolset closes.
 */
class SignalLinks {
    private readonly unlinks = new Set<() => void>();

    /** Runs one request on its own signal; an abort of `caller` aborts it with the same reason. */
    async run<T>(caller: AbortSignal | undefined, request: (signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
        if (!caller) return request(undefined);
        const own = new AbortController();
        const follow = () => own.abort(caller.reason);
        const unlink = () => {
            caller.removeEventListener("abort", follow);
            this.unlinks.delete(unlink);
        };
        if (caller.aborted) {
            follow();
        } else {
            caller.addEventListener("abort", follow, { once: true });
            this.unlinks.add(unlink);
        }
        try {
            return await request(own.signal);
        } finally {
            unlink();
        }
    }

    /** Takes every link off, also those of requests still in flight. */
    clear(): void {
        for (const unlink of [...this.unlinks]) unlink();
    }
}

/** The tools the app offers for these tasks. */
async function listedTools(client: Client, taskHids: string[], links: SignalLinks, signal?: AbortSignal): Promise<Tool[]> {
    try {
        return (await links.run(signal, (own) => client.listTools({ _meta: { [SELECTED_TASKS_META]: taskHids } }, { signal: own }))).tools;
    } catch (error) {
        // A server without one registered tool does not know the method at all.
        if (error instanceof McpError && error.code === ErrorCode.MethodNotFound) return [];
        throw error;
    }
}

/** A tool's answer as the text the model reads. */
function toolText(result: Record<string, unknown>): string {
    const parts = Array.isArray(result.content) ? (result.content as ContentBlock[]) : [];
    return parts.map((part) => (part.type === "text" ? part.text : JSON.stringify(part))).join("\n");
}

/** The SDK's own timeout (60 s) names no app: it is an app that does not answer. */
function unreachableOnTimeout(error: unknown): unknown {
    return error instanceof McpError && error.code === ErrorCode.RequestTimeout
        ? new Error("The MCP Server app cannot be reached or failed (no response).")
        : error;
}

/**
 * Connects to the MCP Server app and returns the tools of these tasks the api's user may use.
 * `initialize` and the tool list happen here; `close` needs no network. When every tool the app
 * lists has a name providers refuse, that fails here, so the node does not blame the user's rights.
 */
export async function connectMcpTools(api: IMcpApi, taskHids: string[], options: { signal?: AbortSignal } = {}): Promise<IMcpToolset> {
    const client = new Client({ name: "herp-ai", version: "1.0.0" });
    const { signal } = options;
    const links = new SignalLinks();
    const close = async () => {
        links.clear();
        await client.close();
    };
    try {
        await links.run(signal, (own) => client.connect(new RestMcpTransport(api), { signal: own }));
        let calls = 0;
        const tools: ToolSet = {};
        const titles = new Map<string, string>();
        const refusedNames: string[] = [];
        for (const tool of await listedTools(client, taskHids, links, signal)) {
            if (!TOOL_NAME.test(tool.name)) {
                console.warn(`MCP tool "${tool.name}" skipped: model providers refuse that name.`);
                refusedNames.push(tool.name);
                continue;
            }
            titles.set(tool.name, tool.title ?? tool.annotations?.title ?? tool.name);
            tools[tool.name] = dynamicTool({
                description: tool.description ?? tool.title ?? tool.name,
                inputSchema: jsonSchema<unknown>(tool.inputSchema as JsonSchema),
                execute: async (input, { abortSignal }) => {
                    if (++calls > MAX_TOOL_CALLS) throw new Error("Tool call limit reached: answer with what you have.");
                    return toolText(await links.run(abortSignal, (own) => client.callTool(
                        { name: tool.name, arguments: input as Record<string, unknown>, _meta: { [SELECTED_TASKS_META]: taskHids } },
                        undefined,
                        { signal: own },
                    )));
                },
            });
        }
        if (Object.keys(tools).length === 0 && refusedNames.length > 0) {
            // One example, cut short: the engine keeps only the first 300 characters of a reason.
            const [first] = refusedNames;
            const example = first.length > 40 ? `${first.slice(0, 40)}…` : first;
            const count = refusedNames.length === 1 ? "1 AI task" : `${refusedNames.length} AI tasks`;
            throw new Error(`No usable tool: model providers refuse the names of ${count}, such as "${example}". `
                + "Rename them to letters, digits, _ and - (at most 64).");
        }
        return { tools, titles, close };
    } catch (error) {
        await close();
        // The SDK reports a caller's abort as a timeout: it is the caller giving up, not the app.
        if (signal?.aborted) throw signal.reason;
        throw unreachableOnTimeout(error);
    }
}
