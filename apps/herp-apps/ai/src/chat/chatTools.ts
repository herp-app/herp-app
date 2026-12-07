import { isHid, isHidOfType } from "herp-types";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMcpApi, IMcpToolset } from "../mcp/mcpClient.js";
import { connectMcpTools, McpAppMissing } from "../mcp/mcpClient.js";
import { statusOf } from "./turnEvents.js";

/**
 * @file The tools of a chat turn. The MCP Server app turns only the tasks a message names into
 * tools, so the chat first lists the `mcp/aiTask` hids as the user, in the request's tenant and in
 * the default tenant (the mcp registry reads both). It takes every enabled task the user may read,
 * at most 64, and leaves out the kinds that write (create, workflow). The list is read page by page
 * until 64 read tasks are found or it ends, or until the turn's signal fires: the signal goes to each
 * page's read and ends a read in flight. A user who may not read tasks, or an installation without
 * the MCP Server app, gets a chat without tools. Every call to the app goes through a wrapper that
 * takes the turn's newest user token and passes its signal on.
 */

/** Providers limit the number of tools; more would also drown the model. */
export const MAX_CHAT_TOOLS = 64;
/** The pages of tasks read per tenant at most: 1 024 tasks. */
export const MAX_TASK_PAGES = 16;

const TASK_BUNDLE = "mcp";
const TASK_ENTITY = "aiTask";
const TASK_TYPE = "Content__mcp__aiTask";
/** The kinds of a task that only read. A write needs a confirm step the chat does not have yet. */
const READ_KINDS: ReadonlyArray<string> = ["search", "list", "get"];

/** One page of the enabled tasks, in a fixed order so the pages do not overlap. */
const enabledTasks = (page: number): RestApiQueryString => ({
    filter: JSON.stringify({ _hid: "", fields: { enabled: { $eq: true }, deleted: { $ne: true } } }),
    sort: JSON.stringify({ createdAt: 1 }),
    limit: MAX_CHAT_TOOLS,
    skip: page * MAX_CHAT_TOOLS,
});

/** The slice of herp-connect's content api the listing needs, a connector acting as the user. */
export interface ITaskHidSource {
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: { tenant?: string | null; signal?: AbortSignal }): Promise<IListResponse<T>>;
}

/** Whether the record is an enabled task of a kind that only reads. */
function isReadTask(record: IValues): boolean {
    if (!isHid(record._hid) || !isHidOfType(record._hid, TASK_TYPE)) return false;
    if (record.enabled !== true || record.deleted === true) return false;
    const kind: unknown = record.kind;
    if (!kind || typeof kind !== "object") return false;
    // The block's one key that does not start with "_" names the kind (see the mcp app's taskRegistry).
    const choices = Object.keys(kind).filter((key) => !key.startsWith("_"));
    return choices.length === 1 && READ_KINDS.includes(choices[0]);
}

/**
 * One page of the tasks of one tenant. None when the user may not read tasks there or the entity
 * does not exist. A read the signal ends fails with the signal's reason, as the listing does.
 */
async function listPage(source: ITaskHidSource, page: number, options: { tenant?: null; signal?: AbortSignal }): Promise<IValues[]> {
    try {
        const list = await source.listRaw<IValues>(TASK_BUNDLE, TASK_ENTITY, enabledTasks(page), options);
        return Array.isArray(list?.data) ? list.data : [];
    } catch (error) {
        if (options.signal?.aborted) throw options.signal.reason;
        const status = statusOf(error);
        if (status === 403 || status === 404) return [];
        // A new error: the caught one holds the user token in its config.
        throw new Error(`The AI tasks could not be read: ${status === undefined ? "herp did not answer" : `herp answered HTTP ${status}`}.`);
    }
}

/** The hids of the tasks the chat offers as tools: the request tenant's first, then the default tenant's. */
export async function listChatTaskHids(source: ITaskHidSource, signal?: AbortSignal): Promise<string[]> {
    const hids = new Set<string>();
    // The kind is checked here and not in the filter, so a tenant is read page by page: its write
    // tasks must not fill the first page and hide the read tasks behind them.
    for (const tenant of [{}, { tenant: null }] as const) {
        for (let page = 0; page < MAX_TASK_PAGES && hids.size < MAX_CHAT_TOOLS; page++) {
            // No page is asked for once the signal fired; one in flight ends with it.
            signal?.throwIfAborted();
            const records = await listPage(source, page, { ...tenant, signal });
            for (const record of records.filter(isReadTask)) hids.add(String(record._hid));
            if (records.length < MAX_CHAT_TOOLS) break;
        }
    }
    return [...hids].slice(0, MAX_CHAT_TOOLS);
}

const NO_TOOLS = (): IMcpToolset => ({ tools: {}, titles: new Map(), close: async () => {} });

/**
 * The user's tools for one turn, on a connection the caller closes. Empty without tasks or without
 * the MCP Server app. The turn's signal ends the listing and the connection.
 */
export async function connectChatTools(source: ITaskHidSource, api: IMcpApi, connect: typeof connectMcpTools = connectMcpTools, signal?: AbortSignal): Promise<IMcpToolset> {
    const hids = await listChatTaskHids(source, signal);
    if (hids.length === 0) return NO_TOOLS();
    try {
        return await connect(api, hids, { signal });
    } catch (error) {
        if (error instanceof McpAppMissing) return NO_TOOLS();
        throw error;
    }
}

/**
 * An api that takes the newest user token for each call, so a long turn outlives a single token. The
 * signal of a call goes on to its POST, so a stopped turn ends its tool call in flight.
 */
export function newestTokenApi(tokens: { newest(): string | undefined }, apiFor: (userToken: string) => IMcpApi): IMcpApi {
    return {
        post: async <T>(path: string, content: unknown, options?: { signal?: AbortSignal }) => {
            const token = tokens.newest();
            if (!token) throw new Error("The user token ran out.");
            return apiFor(token).post<T>(path, content, options);
        },
    };
}
