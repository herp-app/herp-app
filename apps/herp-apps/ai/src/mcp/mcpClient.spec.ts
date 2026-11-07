import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { generateText, isStepCount } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult, JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { IMcpApi, IMcpToolset } from "./mcpClient.js";
import { connectMcpTools, MCP_APP_NAME, RestMcpTransport, SELECTED_TASKS_META } from "./mcpClient.js";

/**
 * @file Specs of the MCP client against a real McpServer behind a real stateless transport: the fake
 * `api.post` answers as axios would, and like the mcp app's route it builds a server per message that
 * holds only the tasks the message names. Covers the messages on the wire, the mapped tools, the
 * refusal messages, that no token survives a refusal, closing, the tool call limit, tool names and an
 * app that does not answer.
 */

const TOKEN = "made-up-user-token";
const SIGNATURE = "made-up-signature";
const NO_USER_TOKEN = "No user token: update the MCP Server app so it may act as the user.";

const FIND = "Content__mcp__aiTask.a1";
const OTHER = "Content__mcp__aiTask.b2";

interface IWireMessage {
    id?: number;
    method?: string;
    params?: { name?: string; arguments?: unknown; _meta?: Record<string, unknown> };
}

interface IFakeTask {
    hid: string;
    name: string;
    title?: string;
    description?: string;
    disabled?: boolean;
    run?: (args: { customerNumber?: string }) => CallToolResult;
}

const FIND_TASK: IFakeTask = { hid: FIND, name: "findCustomer", description: "Find a customer" };

/** The core's proxy and the mcp app's route as one `api.post`. `intercept` answers (or throws) before the route does. */
function setup(tasks: IFakeTask[], intercept?: (message: IWireMessage) => unknown) {
    const posts: Array<{ path: string; message: IWireMessage }> = [];
    const replies: Array<{ method?: string; data: unknown }> = [];
    const api: IMcpApi = {
        post: async <T>(path: string, content: unknown) => {
            const message = content as IWireMessage;
            posts.push({ path, message });
            const canned = intercept?.(message);
            if (canned !== undefined) return { data: canned as T };

            const meta = message.params?._meta?.[SELECTED_TASKS_META];
            const selected: unknown[] = Array.isArray(meta) ? meta : [];
            const server = new McpServer({ name: "herp", version: "1.0.0" });
            for (const task of tasks.filter(({ hid }) => selected.includes(hid))) {
                const tool = server.registerTool(
                    task.name,
                    { title: task.title, description: task.description, inputSchema: { customerNumber: z.string().optional() } },
                    async (args) => task.run?.(args) ?? { content: [{ type: "text", text: `found ${args.customerNumber}` }] },
                );
                if (task.disabled) tool.disable();
            }
            const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
            await server.connect(transport);
            try {
                const response = await transport.handleRequest(
                    new Request("http://herp-app-mcp/api/mcp", {
                        method: "POST",
                        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
                    }),
                    { parsedBody: content },
                );
                const text = await response.text();
                const data: unknown = text ? JSON.parse(text) : "";
                replies.push({ method: message.method, data });
                if (!response.ok) throw axiosError(response.status, data);
                return { data: data as T };
            } finally {
                await transport.close();
                await server.close();
            }
        },
    };
    return {
        api,
        posts,
        replies,
        methods: () => posts.map(({ message }) => message.method),
        sent: (method: string) => posts.filter(({ message }) => message.method === method).map(({ message }) => message),
    };
}

/** What a failed axios call looks like: the token and the signature sit in its config. */
function axiosError(status?: number, data?: unknown): Error {
    const config = { headers: { Authorization: `Signature signature="${SIGNATURE}"`, "x-herp-user-token": TOKEN } };
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        isAxiosError: true,
        config,
        request: { headers: config.headers },
        ...(status === undefined ? {} : { response: { status, data, config } }),
    });
}

function failOn(method: string, error: Error) {
    return (message: IWireMessage) => {
        if (message.method === method) throw error;
        return undefined;
    };
}

function execute(toolset: IMcpToolset, name: string, input: unknown = {}, abortSignal?: AbortSignal): Promise<unknown> {
    return Promise.resolve(toolset.tools[name].execute!(input, { toolCallId: "c-1", messages: [], abortSignal, context: {} }));
}

function answer(text: string) {
    return {
        content: [{ type: "text" as const, text }],
        finishReason: { unified: "stop" as const, raw: undefined },
        usage: {
            inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
            outputTokens: { total: 5, text: 5, reasoning: undefined },
        },
        warnings: [],
    };
}

function toolCalls(toolName: string, inputs: string[]) {
    return {
        ...answer(""),
        content: inputs.map((input, index) => ({ type: "tool-call" as const, toolCallId: `c-${index}`, toolName, input })),
        finishReason: { unified: "tool-calls" as const, raw: undefined },
    };
}

afterEach(() => {
    jest.restoreAllMocks();
});

describe("connectMcpTools", () => {

    it("pins the contract with the mcp app", () => {
        expect(MCP_APP_NAME).toBe("mcp.herp.app");
        expect(SELECTED_TASKS_META).toBe("app.herp.mcp/tasks");
    });

    it("initializes, then lists the node's tasks, every message on POST /mcp", async () => {
        const { api, posts, methods, sent } = setup([FIND_TASK]);

        await connectMcpTools(api, [FIND, OTHER]);

        expect(posts.map(({ path }) => path)).toEqual(["/mcp", "/mcp", "/mcp"]);
        expect(methods()).toEqual(["initialize", "notifications/initialized", "tools/list"]);
        expect(sent("tools/list")[0].params?._meta?.[SELECTED_TASKS_META]).toEqual([FIND, OTHER]);
    });

    it("offers only what the app lists", async () => {
        const { api } = setup([FIND_TASK, { hid: OTHER, name: "other" }]);

        const { tools } = await connectMcpTools(api, [FIND]);

        expect(Object.keys(tools)).toEqual(["findCustomer"]);
    });

    it("describes a tool by its description, else its title, else its name", async () => {
        const { api } = setup([
            FIND_TASK,
            { hid: OTHER, name: "titled", title: "A title" },
            { hid: "Content__mcp__aiTask.c3", name: "bare" },
        ]);

        const { tools } = await connectMcpTools(api, [FIND, OTHER, "Content__mcp__aiTask.c3"]);

        expect(tools.findCustomer.description).toBe("Find a customer");
        expect(tools.titled.description).toBe("A title");
        expect(tools.bare.description).toBe("bare");
    });

    it("sends tools/call with the arguments and the node's tasks, and returns the text", async () => {
        const { api, sent } = setup([FIND_TASK]);
        const toolset = await connectMcpTools(api, [FIND, OTHER]);

        const result = await execute(toolset, "findCustomer", { customerNumber: "42" });

        expect(result).toBe("found 42");
        expect(sent("tools/call")).toHaveLength(1);
        expect(sent("tools/call")[0].params).toMatchObject({
            name: "findCustomer",
            arguments: { customerNumber: "42" },
            _meta: { [SELECTED_TASKS_META]: [FIND, OTHER] },
        });
    });

    it("joins text parts by line and writes other parts as JSON", async () => {
        const image = { type: "image" as const, data: "AAAA", mimeType: "image/png" };
        const { api } = setup([{
            ...FIND_TASK,
            run: () => ({ content: [{ type: "text", text: "one" }, image, { type: "text", text: "two" }] }),
        }]);
        const toolset = await connectMcpTools(api, [FIND]);

        expect(await execute(toolset, "findCustomer")).toBe(`one\n${JSON.stringify(image)}\ntwo`);
    });

    it("returns a tool's error as text, so the model can react", async () => {
        const { api } = setup([{
            ...FIND_TASK,
            run: () => ({ isError: true, content: [{ type: "text", text: "Request failed with status code 403" }] }),
        }]);
        const toolset = await connectMcpTools(api, [FIND]);

        expect(await execute(toolset, "findCustomer")).toBe("Request failed with status code 403");
    });

    it("sends no tool call once the abort signal has fired", async () => {
        const { api, sent } = setup([FIND_TASK]);
        const toolset = await connectMcpTools(api, [FIND]);

        await expect(execute(toolset, "findCustomer", {}, AbortSignal.abort(new Error("budget")))).rejects.toThrow("budget");

        expect(sent("tools/call")).toHaveLength(0);
    });

    it("ends a running tool call with the abort signal, and sends no cancel the stateless route cannot match", async () => {
        const { api, methods } = setup([FIND_TASK]);
        const hanging: IMcpApi = {
            post: <T>(path: string, content: unknown) => ((content as IWireMessage).method === "tools/call"
                ? new Promise<{ data: T }>(() => undefined)
                : api.post<T>(path, content)),
        };
        const toolset = await connectMcpTools(hanging, [FIND]);
        const budget = new AbortController();

        const running = execute(toolset, "findCustomer", {}, budget.signal);
        budget.abort(new Error("budget"));

        await expect(running).rejects.toThrow("budget");
        expect(methods()).not.toContain("notifications/cancelled");
    });

    it("gives no tools when the app has no tool at all (-32601)", async () => {
        const { api, methods, replies } = setup([]);

        const toolset = await connectMcpTools(api, [FIND]);

        expect(methods()).toEqual(["initialize", "notifications/initialized", "tools/list"]);
        expect(replies.find(({ method }) => method === "tools/list")?.data).toMatchObject({ error: { code: -32601 } });
        expect(toolset.tools).toEqual({});
    });

    it("gives no tools when the node names no task the app knows, and when all are hidden", async () => {
        const unknown = setup([FIND_TASK]);
        expect((await connectMcpTools(unknown.api, [OTHER])).tools).toEqual({});

        const hidden = setup([{ ...FIND_TASK, disabled: true }]);
        expect((await connectMcpTools(hidden.api, [FIND])).tools).toEqual({});
    });

    it("runs through a real generateText with the model seeing name, description and schema", async () => {
        const { api, sent } = setup([FIND_TASK]);
        const toolset = await connectMcpTools(api, [FIND]);
        const model = new MockLanguageModelV4({
            doGenerate: [toolCalls("findCustomer", ['{"customerNumber":"42"}']), answer("It is Acme.")],
        });

        const result = await generateText({ model, prompt: "Who is 42?", tools: toolset.tools, stopWhen: isStepCount(3) });

        expect(result.text).toBe("It is Acme.");
        expect(sent("tools/call")).toHaveLength(1);
        expect(model.doGenerateCalls[0].tools).toEqual([expect.objectContaining({
            type: "function",
            name: "findCustomer",
            description: "Find a customer",
            inputSchema: expect.objectContaining({ type: "object", properties: { customerNumber: { type: "string" } } }),
        })]);
        const toolMessage = model.doGenerateCalls[1].prompt.find((message) => message.role === "tool");
        expect(JSON.stringify(toolMessage)).toContain("found 42");
    });
});

describe("refused calls", () => {

    it.each<[string, number | undefined, unknown, string]>([
        ["a 404", 404, undefined, "The MCP Server app is not installed, or older than 1.2.0."],
        ["a 500", 500, undefined, "The MCP Server app cannot be reached or failed (HTTP 500)."],
        ["a 503", 503, { error: { message: "ignored" } }, "The MCP Server app cannot be reached or failed (HTTP 503)."],
        ["no response", undefined, undefined, "The MCP Server app cannot be reached or failed (no response)."],
        ["a delegated 403", 403, { reason: "delegated-not-an-app" }, "herp refused the user token: delegated-not-an-app."],
        ["a delegated 401", 401, { reason: "delegated-invalid" }, "herp refused the user token: delegated-invalid."],
        ["a JSON-RPC 401", 401, { jsonrpc: "2.0", error: { code: -32000, message: NO_USER_TOKEN }, id: null }, NO_USER_TOKEN],
        ["a plain message", 403, { message: "No access" }, "No access"],
        ["another reason", 403, { reason: "other" }, "herp refused the AI app's call: other."],
        ["a refused signature", 401, { reason: "jwt must be provided" }, "herp refused the AI app's call: jwt must be provided."],
        ["an empty reason", 403, { reason: "" }, "The MCP Server app refused the call (HTTP 403)."],
        ["an empty body", 403, "", "The MCP Server app refused the call (HTTP 403)."],
        ["an html body", 400, "<html></html>", "The MCP Server app refused the call (HTTP 400)."],
    ])("%s fails the connect with its message", async (_case, status, data, message) => {
        const { api, methods } = setup([FIND_TASK], failOn("initialize", axiosError(status, data)));

        await expect(connectMcpTools(api, [FIND])).rejects.toThrow(new Error(message));

        expect(methods()).toEqual(["initialize"]);
    });

    it("a refused tool list fails with the route's reason", async () => {
        const { api } = setup([FIND_TASK], failOn("tools/list", axiosError(401, { jsonrpc: "2.0", error: { code: -32000, message: "herp refused the user token: delegated-expired." }, id: null })));

        await expect(connectMcpTools(api, [FIND])).rejects.toThrow("herp refused the user token: delegated-expired.");
    });

    it.each(["initialize", "notifications/initialized", "tools/list", "tools/call"])("nothing of the token survives a refused %s", async (method) => {
        const { api } = setup([FIND_TASK], failOn(method, axiosError(403)));

        const error = await connectMcpTools(api, [FIND])
            .then((toolset) => execute(toolset, "findCustomer"))
            .then(() => undefined, (reason: unknown) => reason as Error);

        expect(error).toBeInstanceOf(Error);
        expect(error?.message).toBe("The MCP Server app refused the call (HTTP 403).");
        expect(Object.getOwnPropertyNames(error).sort()).toEqual(["message", "stack"]);
        const properties = Object.getOwnPropertyNames(error).map((name) => String((error as unknown as Record<string, unknown>)[name]));
        expect(properties.join("\n")).not.toContain(TOKEN);
        expect(properties.join("\n")).not.toContain(SIGNATURE);
        expect(error?.cause).toBeUndefined();
    });
});

describe("closing", () => {

    it("close closes the client without another POST", async () => {
        const close = jest.spyOn(RestMcpTransport.prototype, "close");
        const { api, posts } = setup([FIND_TASK]);
        const toolset = await connectMcpTools(api, [FIND]);
        const before = posts.length;

        await toolset.close();

        expect(close).toHaveBeenCalledTimes(1);
        expect(posts).toHaveLength(before);
        await expect(execute(toolset, "findCustomer")).rejects.toThrow("Not connected");
    });

    it("a refused list closes the client", async () => {
        const close = jest.spyOn(RestMcpTransport.prototype, "close");
        const { api } = setup([FIND_TASK], failOn("tools/list", axiosError(500)));

        await expect(connectMcpTools(api, [FIND])).rejects.toThrow("(HTTP 500)");

        expect(close).toHaveBeenCalledTimes(1);
    });

    it("a JSON-RPC failure on the list closes the client and is not taken for an empty list", async () => {
        const close = jest.spyOn(RestMcpTransport.prototype, "close");
        const { api } = setup([FIND_TASK], (message) => (message.method === "tools/list"
            ? { jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "Internal server error" } }
            : undefined));

        await expect(connectMcpTools(api, [FIND])).rejects.toThrow("Internal server error");

        expect(close).toHaveBeenCalledTimes(1);
    });

    it("a refused initialize leaves the client closed", async () => {
        const close = jest.spyOn(RestMcpTransport.prototype, "close");
        const { api } = setup([FIND_TASK], failOn("initialize", axiosError(404)));

        await expect(connectMcpTools(api, [FIND])).rejects.toThrow("not installed");

        expect(close).toHaveBeenCalledTimes(1);
    });
});

describe("tool call limit", () => {
    const LIMIT = "Tool call limit reached: answer with what you have.";

    it("refuses the 51st call of a toolset without a POST", async () => {
        const { api, sent } = setup([FIND_TASK]);
        const toolset = await connectMcpTools(api, [FIND]);
        for (let call = 0; call < 50; call++) await execute(toolset, "findCustomer");

        await expect(execute(toolset, "findCustomer")).rejects.toThrow(new Error(LIMIT));

        expect(sent("tools/call")).toHaveLength(50);
    });

    it("counts over all tools of a toolset, and per toolset", async () => {
        const { api } = setup([FIND_TASK, { hid: OTHER, name: "other" }]);
        const toolset = await connectMcpTools(api, [FIND, OTHER]);
        for (let call = 0; call < 50; call++) await execute(toolset, call % 2 ? "findCustomer" : "other");

        await expect(execute(toolset, "other")).rejects.toThrow(LIMIT);

        const fresh = await connectMcpTools(api, [FIND, OTHER]);
        await expect(execute(fresh, "other")).resolves.toBe("found undefined");
    });

    it("reaches the model as a tool error and the loop goes on", async () => {
        const { api, sent } = setup([FIND_TASK]);
        const toolset = await connectMcpTools(api, [FIND]);
        const model = new MockLanguageModelV4({
            doGenerate: [toolCalls("findCustomer", Array.from({ length: 51 }, () => "{}")), answer("Done.")],
        });

        const result = await generateText({ model, prompt: "Find them all", tools: toolset.tools, stopWhen: isStepCount(3) });

        expect(result.text).toBe("Done.");
        expect(sent("tools/call")).toHaveLength(50);
        const toolMessage = model.doGenerateCalls[1].prompt.find((message) => message.role === "tool");
        expect(JSON.stringify(toolMessage).split(LIMIT)).toHaveLength(2);
    });
});

describe("tool names", () => {

    it("skips a name model providers refuse and warns with the name", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        const longest = "n".repeat(64);
        const tooLong = "n".repeat(65);
        const names = ["find_customer-1", longest, "a.b", tooLong];
        const { api } = setup(names.map((name) => ({ hid: `Content__mcp__aiTask.${name}`, name })));

        const { tools } = await connectMcpTools(api, names.map((name) => `Content__mcp__aiTask.${name}`));

        expect(Object.keys(tools)).toEqual(["find_customer-1", longest]);
        expect(warn).toHaveBeenCalledTimes(2);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"a.b"'));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(`"${tooLong}"`));
    });

    it("fails when providers refuse every name the app lists, and closes the client", async () => {
        jest.spyOn(console, "warn").mockImplementation(() => undefined);
        const close = jest.spyOn(RestMcpTransport.prototype, "close");
        const tooLong = "n".repeat(65);
        const { api } = setup([{ hid: FIND, name: "find.customer" }, { hid: OTHER, name: tooLong }]);

        await expect(connectMcpTools(api, [FIND, OTHER])).rejects.toThrow(new Error('No usable tool: model providers refuse the names of 2 AI tasks, such as "find.customer". '
            + "Rename them to letters, digits, _ and - (at most 64)."));

        expect(close).toHaveBeenCalledTimes(1);
    });

    it("keeps that message short: one example, cut at 40 characters", async () => {
        jest.spyOn(console, "warn").mockImplementation(() => undefined);
        const tooLong = "n".repeat(65);
        const { api } = setup([{ hid: FIND, name: tooLong }]);

        await expect(connectMcpTools(api, [FIND])).rejects.toThrow(new Error(`No usable tool: model providers refuse the names of 1 AI task, such as "${"n".repeat(40)}…". `
            + "Rename them to letters, digits, _ and - (at most 64)."));
    });
});

describe("an app that does not answer", () => {
    const UNREACHABLE = "The MCP Server app cannot be reached or failed (no response).";

    afterEach(() => {
        jest.useRealTimers();
    });

    it.each(["initialize", "tools/list"])("fails a hung %s at the SDK's timeout as unreachable, and closes the client", async (method) => {
        jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask", "setImmediate"] });
        const close = jest.spyOn(RestMcpTransport.prototype, "close");
        const { api } = setup([FIND_TASK]);
        let reached: () => void = () => undefined;
        const hangs = new Promise<void>((resolve) => { reached = resolve; });
        const hanging: IMcpApi = {
            post: <T>(path: string, content: unknown) => {
                if ((content as IWireMessage).method !== method) return api.post<T>(path, content);
                reached();
                return new Promise<{ data: T }>(() => undefined);
            },
        };

        const connecting = connectMcpTools(hanging, [FIND]).then(() => undefined, (reason: unknown) => reason);
        await hangs;
        await jest.advanceTimersByTimeAsync(59_999);
        expect(close).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);

        expect(await connecting).toEqual(new Error(UNREACHABLE));
        expect(close).toHaveBeenCalledTimes(1);
    });
});

describe("RestMcpTransport", () => {
    const PING: JSONRPCMessage = { jsonrpc: "2.0", id: 1, method: "ping" };

    function transportAnswering(data: unknown) {
        const delivered: JSONRPCMessage[] = [];
        const transport = new RestMcpTransport({ post: async <T>() => ({ data: data as T }) });
        transport.onmessage = (message) => { delivered.push(message); };
        return { transport, delivered };
    }

    it("delivers an answer", async () => {
        const reply = { jsonrpc: "2.0", id: 1, result: {} };
        const { transport, delivered } = transportAnswering(reply);

        await transport.send(PING);

        expect(delivered).toEqual([reply]);
    });

    it("delivers each entry of a batch answer", async () => {
        const replies = [{ jsonrpc: "2.0", id: 1, result: {} }, { jsonrpc: "2.0", id: 2, result: {} }];
        const { transport, delivered } = transportAnswering(replies);

        await transport.send(PING);

        expect(delivered).toEqual(replies);
    });

    it("delivers nothing for a 202 without a body", async () => {
        const { transport, delivered } = transportAnswering("");

        await transport.send(PING);

        expect(delivered).toEqual([]);
    });

    it("fires onclose on close", async () => {
        const { transport } = transportAnswering("");
        let closed = 0;
        transport.onclose = () => { closed++; };

        await transport.close();

        expect(closed).toBe(1);
    });

    it("rejects a refused send with a new error", async () => {
        const refused = axiosError(404);
        const transport = new RestMcpTransport({ post: async () => { throw refused; } });

        const error = await transport.send(PING).then(() => undefined, (reason: unknown) => reason);

        expect(error).not.toBe(refused);
        expect(error).toEqual(new Error("The MCP Server app is not installed, or older than 1.2.0."));
    });
});
