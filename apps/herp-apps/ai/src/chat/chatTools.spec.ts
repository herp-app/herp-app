import { describe, expect, it, jest } from "@jest/globals";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMcpApi, IMcpToolset } from "../mcp/mcpClient.js";
import { McpAppMissing } from "../mcp/mcpClient.js";
import type { ITaskHidSource } from "./chatTools.js";
import { MAX_CHAT_TOOLS, MAX_TASK_PAGES, connectChatTools, listChatTaskHids, newestTokenApi } from "./chatTools.js";

/**
 * @file Specs of the chat's tools: the aiTask hids listed as the user in the request tenant and the
 * default tenant, without disabled, deleted and write tasks and capped at 64, read page by page so
 * write tasks cannot hide the read tasks behind them; no tools when the user may not read tasks or
 * the MCP Server app is missing; a turn's signal that reaches every page read, stops the listing and
 * reaches the connection;
 * and the api wrapper that takes the newest token on every call and hands the signal on.
 */

const task = (n: number, extra: Record<string, unknown> = {}): IValues => ({
    _hid: `Content__mcp__aiTask.${String(n).padStart(24, "0")}`, name: `task${n}`, enabled: true, kind: { search: {} }, ...extra,
});
const hid = (n: number) => String(task(n)._hid);

function source(own: IValues[] | Error, shared: IValues[] | Error = []) {
    const calls: Array<{ bundle: string; entity: string; params?: { limit?: number; skip?: number; sort?: string; filter?: string }; tenant?: string | null }> = [];
    const content: ITaskHidSource = {
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: { limit?: number; skip?: number; sort?: string; filter?: string }, options?: { tenant?: string | null }) => {
            calls.push({ bundle, entity, params, ...(options ? { tenant: options.tenant } : {}) });
            const rows = options?.tenant === null ? shared : own;
            if (rows instanceof Error) throw rows;
            // Like herp: one page of the list, and the size of the whole list.
            const page = rows.slice(params?.skip ?? 0, (params?.skip ?? 0) + (params?.limit ?? rows.length));
            return { data: page, length: rows.length } as IListResponse<T>;
        },
    };
    return { content, calls };
}

function refused(status: number): Error {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        config: { headers: { "x-herp-user-token": "made-up-token" } },
        response: { status },
    });
}

const toolset = (): IMcpToolset => ({ tools: {}, titles: new Map([["task1", "Task one"]]), close: async () => {} });
const api: IMcpApi = { post: async () => { throw new Error("not called"); } };

describe("listChatTaskHids", () => {

    it("lists the tasks of the request tenant, then of the default tenant, each hid once", async () => {
        const { content, calls } = source([task(1), task(2)], [task(2), task(3)]);

        await expect(listChatTaskHids(content)).resolves.toEqual([hid(1), hid(2), hid(3)]);
        expect(calls.map(({ bundle, entity, tenant }) => ({ bundle, entity, tenant }))).toEqual([
            { bundle: "mcp", entity: "aiTask", tenant: undefined },
            { bundle: "mcp", entity: "aiTask", tenant: null },
        ]);
        expect(JSON.parse(calls[0].params?.filter ?? "{}")).toEqual({ _hid: "", fields: { enabled: { $eq: true }, deleted: { $ne: true } } });
    });

    it("leaves out disabled and deleted tasks, whatever the filter returned", async () => {
        const { content } = source([task(1, { enabled: false }), task(2, { deleted: true }), task(3)]);

        await expect(listChatTaskHids(content)).resolves.toEqual([hid(3)]);
    });

    it("leaves out tasks of a write kind and tasks without one kind", async () => {
        const { content } = source([
            task(1, { kind: { create: {} } }), task(2, { kind: { workflow: {} } }), task(3, { kind: { get: "hid" } }),
            task(4, { kind: { _hid: "x", list: {} } }), task(5, { kind: undefined }), task(6, { kind: { search: {}, create: {} } }),
        ]);

        await expect(listChatTaskHids(content)).resolves.toEqual([hid(3), hid(4)]);
    });

    it("leaves out a record whose hid is no aiTask hid", async () => {
        const { content } = source([{ _hid: "__proto__", enabled: true, kind: { search: {} } }, { _hid: "Content__ai__aiProvider.000000000000000000000001", enabled: true, kind: { search: {} } }]);

        await expect(listChatTaskHids(content)).resolves.toEqual([]);
    });

    it("caps the tools at 64", async () => {
        const { content } = source(Array.from({ length: 50 }, (_, n) => task(n)), Array.from({ length: 50 }, (_, n) => task(100 + n)));

        const hids = await listChatTaskHids(content);

        expect(MAX_CHAT_TOOLS).toBe(64);
        expect(hids).toHaveLength(64);
        expect(hids[0]).toBe(hid(0));
        expect(hids[63]).toBe(hid(113));
    });

    it("finds the read tasks behind a full page of write tasks", async () => {
        const writes = Array.from({ length: 64 }, (_, n) => task(n, { kind: n % 2 ? { create: {} } : { workflow: {} } }));
        const reads = Array.from({ length: 6 }, (_, n) => task(100 + n));
        const { content, calls } = source([...writes, ...reads]);

        await expect(listChatTaskHids(content)).resolves.toEqual(reads.map((record) => String(record._hid)));
        const own = calls.filter(({ tenant }) => tenant === undefined).map(({ params }) => params);
        expect(own.map((params) => ({ skip: params?.skip, limit: params?.limit }))).toEqual([{ skip: 0, limit: 64 }, { skip: 64, limit: 64 }]);
        // A fixed order, so the pages do not overlap.
        expect(own.every((params) => params?.sort === JSON.stringify({ createdAt: 1 }))).toBe(true);
    });

    it("stops reading once it has 64 read tasks", async () => {
        const { content, calls } = source(Array.from({ length: 200 }, (_, n) => task(n)), [task(900)]);

        await expect(listChatTaskHids(content)).resolves.toHaveLength(64);
        expect(calls).toHaveLength(1);
    });

    it("reads a bounded number of pages per tenant", async () => {
        const { content, calls } = source(Array.from({ length: 64 * (MAX_TASK_PAGES + 2) }, (_, n) => task(n, { kind: { create: {} } })), [task(900_000)]);

        await expect(listChatTaskHids(content)).resolves.toEqual([hid(900_000)]);
        expect(calls.filter(({ tenant }) => tenant === undefined)).toHaveLength(MAX_TASK_PAGES);
    });

    it.each([403, 404])("gives no tasks of a tenant on a %i", async (status) => {
        const { content } = source(refused(status), [task(3)]);

        await expect(listChatTaskHids(content)).resolves.toEqual([hid(3)]);
    });

    it("fails on another refusal with a new error that holds no token", async () => {
        const { content } = source(refused(500));

        const error = await listChatTaskHids(content).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe("The AI tasks could not be read: herp answered HTTP 500.");
        expect(JSON.stringify(error, Object.getOwnPropertyNames(error as Error))).not.toContain("made-up-token");
    });
});

describe("listChatTaskHids with a signal", () => {

    it("reads no further page once the signal fired", async () => {
        const stop = new AbortController();
        // Write tasks only: the first page finds no tool, so the listing would read on.
        const { content, calls } = source(Array.from({ length: 3 * MAX_CHAT_TOOLS }, (_, n) => task(n + 1, { kind: { create: {} } })));
        const watched: ITaskHidSource = {
            listRaw: async <T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: { tenant?: string | null }) => {
                const page = await content.listRaw<T>(bundle, entity, params, options);
                stop.abort(new Error("stopped"));
                return page;
            },
        };

        await expect(listChatTaskHids(watched, stop.signal)).rejects.toThrow("stopped");

        expect(calls).toHaveLength(1);
    });

    it("reads nothing when the signal fired before", async () => {
        const { content, calls } = source([task(1)]);

        await expect(listChatTaskHids(content, AbortSignal.abort(new Error("stopped")))).rejects.toThrow("stopped");

        expect(calls).toEqual([]);
    });

    it("hands the signal to every page it reads, in both tenants", async () => {
        const { content } = source([task(1)], [task(2)]);
        const signals: Array<AbortSignal | undefined> = [];
        const watched: ITaskHidSource = {
            listRaw: async <T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: { tenant?: string | null; signal?: AbortSignal }) => {
                signals.push(options?.signal);
                return content.listRaw<T>(bundle, entity, params, options);
            },
        };
        const signal = new AbortController().signal;

        await expect(listChatTaskHids(watched, signal)).resolves.toEqual([hid(1), hid(2)]);

        expect(signals).toEqual([signal, signal]);
    });

    it("fails with the signal's reason when a page is cut off by it, not as a failure of herp", async () => {
        const stop = new AbortController();
        const cutOff: ITaskHidSource = {
            listRaw: async (_bundle: string, _entity: string, _params?: RestApiQueryString, options?: { tenant?: string | null; signal?: AbortSignal }) => {
                stop.abort(new Error("stopped"));
                // As herp-connect ends a call whose signal fired: axios' cancel, with no response.
                throw Object.assign(new Error("canceled"), { code: "ERR_CANCELED", aborted: options?.signal?.aborted });
            },
        };

        await expect(listChatTaskHids(cutOff, stop.signal)).rejects.toThrow("stopped");
    });
});

describe("connectChatTools", () => {

    it("connects the listed tasks, with the caller's signal", async () => {
        const { content } = source([task(1)]);
        const connect = jest.fn(async (_api: IMcpApi, _hids: string[], _options?: { signal?: AbortSignal }) => toolset());
        const signal = new AbortController().signal;

        const tools = await connectChatTools(content, api, connect, signal);

        expect(connect).toHaveBeenCalledWith(api, [hid(1)], { signal });
        expect(tools.titles.get("task1")).toBe("Task one");
    });

    it("gives an empty toolset without a connection when there is no task", async () => {
        const { content } = source(refused(403), refused(403));
        const connect = jest.fn(async (_api: IMcpApi, _hids: string[]) => toolset());

        const tools = await connectChatTools(content, api, connect);

        expect(connect).not.toHaveBeenCalled();
        expect(tools.tools).toEqual({});
        expect(tools.titles.size).toBe(0);
        await expect(tools.close()).resolves.toBeUndefined();
    });

    it("gives an empty toolset when the MCP Server app is missing", async () => {
        const { content } = source([task(1)]);

        const tools = await connectChatTools(content, api, async () => { throw new McpAppMissing(); });

        expect(tools.tools).toEqual({});
    });

    it("fails when the app fails another way", async () => {
        const { content } = source([task(1)]);

        await expect(connectChatTools(content, api, async () => { throw new Error("The MCP Server app cannot be reached or failed (HTTP 502)."); }))
            .rejects.toThrow("cannot be reached");
    });
});

describe("newestTokenApi", () => {

    it("takes the newest token on every call", async () => {
        let token: string | undefined = "first";
        const used: string[] = [];
        const wrapped = newestTokenApi({ newest: () => token }, (userToken) => ({
            post: async <T>(path: string, content: unknown) => {
                used.push(`${userToken} ${path} ${String(content)}`);
                return { data: "ok" as T };
            },
        }));

        await wrapped.post("/mcp", 1);
        token = "second";
        await wrapped.post("/mcp", 2);

        expect(used).toEqual(["first /mcp 1", "second /mcp 2"]);
    });

    // The chat's tool calls go through this wrapper: a signal it dropped would leave a stopped
    // turn's tool call running at the mcp app.
    it("hands the signal of a call on to the POST", async () => {
        const signals: Array<AbortSignal | undefined> = [];
        const wrapped = newestTokenApi({ newest: () => "token" }, () => ({
            post: async <T>(_path: string, _content: unknown, options?: { signal?: AbortSignal }) => {
                signals.push(options?.signal);
                return { data: "ok" as T };
            },
        }));
        const controller = new AbortController();

        await wrapped.post("/mcp", 1, { signal: controller.signal });

        expect(signals).toEqual([controller.signal]);
    });

    it("fails without a POST once the token ran out", async () => {
        const post = jest.fn(async () => ({ data: "ok" }));
        const wrapped = newestTokenApi({ newest: () => undefined }, () => ({ post: post as IMcpApi["post"] }));

        await expect(wrapped.post("/mcp", 1)).rejects.toThrow("The user token ran out.");
        expect(post).not.toHaveBeenCalled();
    });
});
