import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { dynamicTool, jsonSchema, simulateReadableStream } from "ai";
import type { LanguageModel, ToolSet } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { IMcpToolset } from "../mcp/mcpClient.js";
import type { IProviderProfile } from "../providers/providerProfile.js";
import type { IStreamRequest, ITurnLimits, ITurnServices } from "./runTurn.js";
import { NoAssistantProvider } from "../providers/assistantProvider.js";
import { DEFAULT_TURN_LIMITS, runTurn, streamChat } from "./runTurn.js";
import type { IStreamPart, TurnEvent } from "./turnEvents.js";
import type { IHistoryMessage } from "./turnInput.js";
import type { ITurn, ITurnStore } from "./turnStore.js";
import { createTurnStore } from "./turnStore.js";

/**
 * @file Specs of one chat turn: the model gets the instructions, the earlier messages the browser
 * sent and the question; the model stream becomes events and the turn ends with done. Nothing is
 * read or written as a record. Every way a turn ends early: the user's stop, a token that runs out,
 * an error, the time budget, the step limit and the event limit, also while a setup call (provider,
 * tools, user label) never answers: the turn still ends with done and frees its running place, and
 * tools handed out after the stop are closed. The last allowed turn offers no tool, and a tool call
 * there anyway runs nothing and fails at the step limit. Text the model writes in two steps
 * is parted by a blank line, and the reason of a failed turn goes to the app log as text. Some cases
 * run the real streamText against a mock model.
 */

const ANNA = "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa";
const PROVIDER_HID = "Content__ai__aiProvider.000000000000000000000007";
const NOW = new Date("2026-11-17T10:00:00.000Z");
const PROFILE: IProviderProfile = { hid: PROVIDER_HID, name: "LM Studio", adapter: "openai-compatible", baseUrl: "http://x/v1", defaultModel: "qwen" };
const MODEL = new MockLanguageModelV4({});
const LIMITS: ITurnLimits = { ...DEFAULT_TURN_LIMITS, tickMs: 5 };

function token(expSeconds: number): string {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${part({ alg: "HS256" })}.${part({ id: ANNA, act: true, exp: expSeconds })}.signature`;
}

interface ISetup {
    parts?: IStreamPart[];
    stream?: ITurnServices["stream"];
    toolset?: IMcpToolset | Error;
    provider?: IProviderProfile | Error;
    maxBytes?: number;
    question?: string;
    history?: IHistoryMessage[];
    /** The setup call that never answers. */
    hang?: SetupCall;
    /** The tools, handed out only when the spec says so. */
    lateToolset?: Promise<IMcpToolset>;
}

type SetupCall = "provider" | "connectTools" | "userLabel";

/** A promise that never settles: a herp call that hangs. */
const never = <T>(): Promise<T> => new Promise<T>(() => {});

/** The answer's text as a client puts it together from the events. */
const answerOf = (events: TurnEvent[]): string => events.map((event) => (event.type === "text" ? event.text : "")).join("");

function setup(options: ISetup = {}) {
    let clock = 0;
    const store: ITurnStore = createTurnStore({ now: () => clock, batchMs: 0, maxBytes: options.maxBytes });
    const started = store.start({ caller: ANNA, tenant: "t1", question: options.question ?? "Which orders are open?", history: options.history ?? [] });
    if ("refused" in started) throw new Error("refused");
    const turn: ITurn = started;
    turn.tokens.offer(ANNA, token(120));

    const requests: IStreamRequest[] = [];
    let providerCalls = 0;
    const modelIds: Array<string | undefined> = [];
    let closed = 0;
    const toolset: IMcpToolset | Error = options.toolset ?? { tools: {}, titles: new Map(), close: async () => { closed++; } };
    /** The signal each setup call got. */
    const signals = new Map<SetupCall, AbortSignal>();
    const services: ITurnServices = {
        provider: async (signal) => {
            providerCalls++;
            signals.set("provider", signal);
            if (options.hang === "provider") return never();
            if (options.provider instanceof Error) throw options.provider;
            return options.provider ?? PROFILE;
        },
        languageModel: (_profile, modelId): LanguageModel => {
            modelIds.push(modelId);
            return MODEL;
        },
        connectTools: async (signal) => {
            signals.set("connectTools", signal);
            if (options.hang === "connectTools") return never();
            if (options.lateToolset) return options.lateToolset;
            if (toolset instanceof Error) throw toolset;
            return toolset;
        },
        stream: options.stream ?? (async function* (request) {
            requests.push(request);
            yield* options.parts ?? [{ type: "text-delta", text: "Three " }, { type: "text-delta", text: "orders." }, { type: "finish", finishReason: "stop" }];
        }),
        userLabel: async (signal) => {
            signals.set("userLabel", signal);
            return options.hang === "userLabel" ? never() : "Anna Example";
        },
        now: () => NOW,
    };
    const events = async (): Promise<TurnEvent[]> => (await store.read(turn, 0, 0)).events;
    return {
        store, turn, services, requests, modelIds, events, signals,
        providerCalls: () => providerCalls,
        closed: () => closed,
        pass: (ms: number) => { clock += ms; },
        run: (limits: ITurnLimits = LIMITS) => runTurn(turn, store, services, limits),
    };
}

/** A stream that yields `first`, then waits until its signal fires. */
function hanging(first: IStreamPart[] = []): ITurnServices["stream"] {
    return async function* (request) {
        yield* first;
        await new Promise<void>((resolve) => {
            if (request.abortSignal.aborted) resolve();
            request.abortSignal.addEventListener("abort", () => resolve());
        });
    };
}

async function until(condition: () => boolean | Promise<boolean>): Promise<void> {
    for (let tries = 0; tries < 400; tries++) {
        if (await condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error("condition never met");
}

describe("runTurn", () => {

    beforeEach(() => {
        // A failed turn logs its reason; the cases that read the log spy on their own.
        jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("parts the text of two model steps with a blank line", async () => {
        const { run, events } = setup({
            parts: [
                { type: "start-step" },
                { type: "text-start", id: "1" },
                { type: "text-delta", text: "I will look up " },
                { type: "text-delta", text: "the orders." },
                { type: "text-end", id: "1" },
                { type: "tool-call", toolCallId: "c-1", toolName: "findOrders", input: {} },
                { type: "tool-result", toolCallId: "c-1", toolName: "findOrders", output: "x" },
                { type: "finish-step" },
                { type: "start-step" },
                { type: "text-start", id: "2" },
                { type: "text-delta", text: "Order 4711 " },
                { type: "text-delta", text: "is open." },
                { type: "text-end", id: "2" },
                { type: "finish-step" },
                { type: "finish", finishReason: "stop" },
            ],
        });

        await run();

        expect((await events()).filter(({ type }) => type === "text").map((event) => (event.type === "text" ? event.text : ""))).toEqual([
            "I will look up ", "the orders.", "\n\n", "Order 4711 ", "is open.",
        ]);
        expect(answerOf(await events())).toBe("I will look up the orders.\n\nOrder 4711 is open.");
    });

    it("parts two text blocks of one step the same way", async () => {
        const { run, events } = setup({
            parts: [
                { type: "text-start", id: "1" }, { type: "text-delta", text: "One." }, { type: "text-end", id: "1" },
                { type: "text-start", id: "2" }, { type: "text-delta", text: "Two." }, { type: "text-end", id: "2" },
                { type: "finish", finishReason: "stop" },
            ],
        });

        await run();

        expect(answerOf(await events())).toBe("One.\n\nTwo.");
    });

    it("adds no blank line before the first text, after the last, or where the text has one", async () => {
        const { run, events } = setup({
            parts: [
                { type: "start-step" },
                { type: "tool-call", toolCallId: "c-1", toolName: "findOrders", input: {} },
                { type: "tool-result", toolCallId: "c-1", toolName: "findOrders", output: "x" },
                { type: "finish-step" },
                { type: "start-step" },
                { type: "text-start", id: "1" }, { type: "text-delta", text: "Looking.\n\n" }, { type: "text-end", id: "1" },
                { type: "finish-step" },
                { type: "start-step" },
                { type: "text-start", id: "2" }, { type: "text-delta", text: "Found." }, { type: "text-end", id: "2" },
                { type: "finish-step" },
                // A step without text: nothing follows the answer.
                { type: "start-step" },
                { type: "text-start", id: "3" }, { type: "text-end", id: "3" },
                { type: "finish-step" },
                { type: "finish", finishReason: "stop" },
            ],
        });

        await run();

        expect((await events()).filter(({ type }) => type === "text")).toHaveLength(2);
        expect(answerOf(await events())).toBe("Looking.\n\nFound.");
    });

    it("writes the reason of a failed turn to the app log, as text with the turn's id", async () => {
        const logged = jest.spyOn(console, "error").mockImplementation(() => {});
        const { run, turn } = setup({ provider: new Error("No AI provider is set up for the assistant.") });

        await run();

        expect(logged.mock.calls).toEqual([[`chat turn ${turn.id} failed:`, "No AI provider is set up for the assistant."]]);
    });

    it("logs nothing for a turn that ends well or is stopped", async () => {
        const logged = jest.spyOn(console, "error").mockImplementation(() => {});
        const done = setup();
        await done.run();
        const stopped = setup({ stream: hanging([{ type: "text-delta", text: "Three" }]) });
        const running = stopped.run();
        await until(async () => (await stopped.events()).length > 0);
        stopped.store.stop(stopped.turn);
        await running;

        expect(logged).not.toHaveBeenCalled();
    });

    it("turns the answer into text events and ends with done", async () => {
        const { run, events, store, turn } = setup();

        await run();

        expect(await events()).toEqual([
            { seq: 0, type: "text", text: "Three " },
            { seq: 1, type: "text", text: "orders." },
            { seq: 2, type: "done", state: "done" },
        ]);
        expect(store.isDone(turn)).toBe(true);
    });

    it("asks the model with the instructions, the earlier messages and the question", async () => {
        const { run, requests } = setup({ history: [{ role: "user", text: "Hi" }, { role: "assistant", text: "Hello" }] });

        await run();

        expect(requests[0].messages).toEqual([
            { role: "user", content: "Hi" },
            { role: "assistant", content: "Hello" },
            { role: "user", content: "Which orders are open?" },
        ]);
        expect(requests[0].instructions).toContain("2026-11-17");
        expect(requests[0].instructions).toContain("Anna Example");
        expect(requests[0].model).toBe(MODEL);
        expect(requests[0].maxSteps).toBe(DEFAULT_TURN_LIMITS.maxSteps);
    });

    it("asks the question alone when there are no earlier messages", async () => {
        const { run, requests } = setup();

        await run();

        expect(requests[0].messages).toEqual([{ role: "user", content: "Which orders are open?" }]);
    });

    it("asks the assistant's provider once, with its default model", async () => {
        const { run, providerCalls, modelIds } = setup();

        await run();

        expect(providerCalls()).toBe(1);
        expect(modelIds).toEqual([undefined]);
    });

    it("shows tool lines with the task title, without input or result", async () => {
        const tools: ToolSet = { findOrders: dynamicTool({ inputSchema: jsonSchema<unknown>({ type: "object" }), execute: async () => "x" }) };
        let closed = 0;
        const { run, events, requests } = setup({
            toolset: { tools, titles: new Map([["findOrders", "Find orders"]]), close: async () => { closed++; } },
            parts: [
                { type: "tool-call", toolCallId: "c-1", toolName: "findOrders", input: { secret: "in" } },
                { type: "tool-result", toolCallId: "c-1", toolName: "findOrders", output: "secret out" },
                { type: "tool-call", toolCallId: "c-2", toolName: "findOrders", input: {} },
                { type: "tool-error", toolCallId: "c-2", toolName: "findOrders", error: new Error("no right") },
                { type: "text-delta", text: "Done." },
                { type: "finish", finishReason: "stop" },
            ],
        });

        await run();

        expect(requests[0].tools).toBe(tools);
        expect(requests[0].instructions).toContain("Use the tools");
        expect((await events()).filter(({ type }) => type === "tool")).toEqual([
            { seq: 0, type: "tool", callId: "c-1", title: "Find orders", state: "running" },
            { seq: 1, type: "tool", callId: "c-1", title: "Find orders", state: "done" },
            { seq: 2, type: "tool", callId: "c-2", title: "Find orders", state: "running" },
            { seq: 3, type: "tool", callId: "c-2", title: "Find orders", state: "error" },
        ]);
        expect(JSON.stringify(await events())).not.toContain("secret");
        expect(closed).toBe(1);
    });

    it("sends the reasoning as events, apart from the answer", async () => {
        const { run, events } = setup({ parts: [{ type: "reasoning-delta", text: "let me think" }, { type: "text-delta", text: "42" }] });

        await run();

        expect((await events())[0]).toEqual({ seq: 0, type: "reasoning", text: "let me think" });
        expect(answerOf(await events())).toBe("42");
    });

    it("ends as stopped when the user stops the turn", async () => {
        const { run, store, turn, events } = setup({ stream: hanging([{ type: "text-delta", text: "Thr" }]) });

        const running = run();
        await until(async () => (await events()).length === 1);
        store.stop(turn);
        await running;

        expect(await events()).toEqual([{ seq: 0, type: "text", text: "Thr" }, { seq: 1, type: "done", state: "stopped" }]);
    });

    it("stops when no request brought a token and under 20 seconds remain", async () => {
        const { run, pass, events } = setup({ stream: hanging([{ type: "text-delta", text: "Thr" }]) });

        const running = run();
        await until(async () => (await events()).length === 1);
        pass(99_000);
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect((await events())).toHaveLength(1);
        pass(2_000);
        await running;

        expect((await events()).at(-1)).toMatchObject({ type: "done", state: "stopped" });
    });

    it("goes on when a request brought a fresh token in time", async () => {
        const { run, pass, turn, store, events } = setup({ stream: hanging([{ type: "text-delta", text: "Thr" }]) });

        const running = run();
        await until(async () => (await events()).length === 1);
        pass(99_000);
        turn.tokens.offer(ANNA, token(99 + 120));
        pass(50_000);
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(store.isDone(turn)).toBe(false);
        store.stop(turn);
        await running;
    });

    it("ends with the error of the model", async () => {
        const { run, events } = setup({ parts: [{ type: "text-delta", text: "Thr" }, { type: "error", error: new Error("model is gone") }] });

        await run();

        expect((await events()).slice(1)).toEqual([
            { seq: 1, type: "error", message: "model is gone" },
            { seq: 2, type: "done", state: "error" },
        ]);
    });

    it("ends with an error when the stream throws", async () => {
        const { run, events } = setup({ stream: async function* () { throw new Error("connection lost"); } });

        await run();

        expect(await events()).toEqual([{ seq: 0, type: "error", message: "connection lost" }, { seq: 1, type: "done", state: "error" }]);
    });

    it("ends with an error when no provider is set up", async () => {
        const { run, events, requests } = setup({ provider: new Error("No AI provider is set up for the assistant.") });

        await run();

        expect(await events()).toEqual([{ seq: 0, type: "error", message: "No AI provider is set up for the assistant." }, { seq: 1, type: "done", state: "error" }]);
        expect(requests).toEqual([]);
    });

    it("marks the error with the reason provider when no assistant provider is set up", async () => {
        jest.spyOn(console, "error").mockImplementation(() => {});
        const missing = new NoAssistantProvider();
        const { run, events } = setup({ provider: missing });

        await run();

        expect(await events()).toEqual([{ seq: 0, type: "error", message: missing.message, reason: "provider" }, { seq: 1, type: "done", state: "error" }]);
    });

    it("ends with an error when the tools cannot be connected", async () => {
        const { run, events } = setup({ toolset: new Error("The MCP Server app cannot be reached or failed (HTTP 502).") });

        await run();

        expect((await events())[0]).toEqual({ seq: 0, type: "error", message: "The MCP Server app cannot be reached or failed (HTTP 502)." });
    });

    it("ends with an error when the model is still calling tools at the step limit", async () => {
        const { run, events } = setup({ parts: [{ type: "tool-call", toolCallId: "c-1", toolName: "x" }, { type: "tool-result", toolCallId: "c-1", toolName: "x" }, { type: "finish", finishReason: "tool-calls" }] });

        await run();

        expect((await events()).slice(-2)).toEqual([
            { seq: 2, type: "error", message: `The assistant did not finish within ${DEFAULT_TURN_LIMITS.maxSteps} steps: it was still using tools.` },
            { seq: 3, type: "done", state: "error" },
        ]);
    });

    it("ends with an error when the time budget is over", async () => {
        const { run, events } = setup({ stream: hanging([{ type: "text-delta", text: "Thr" }]) });

        await run({ ...LIMITS, budgetMs: 40 });

        expect((await events()).slice(-2)).toEqual([
            { seq: 1, type: "error", message: "No final answer within 0.04 seconds." },
            { seq: 2, type: "done", state: "error" },
        ]);
    });

    it("ends with an error when the events of the turn pass their limit", async () => {
        const { run, events } = setup({
            maxBytes: 200,
            parts: [{ type: "text-delta", text: "a".repeat(100) }, { type: "text-delta", text: "b".repeat(200) }, { type: "text-delta", text: "never" }],
        });

        await run();

        expect((await events()).slice(-2)).toEqual([
            { seq: 1, type: "error", message: "The answer is too long and was cut off." },
            { seq: 2, type: "done", state: "error" },
        ]);
        expect(answerOf(await events())).toBe("a".repeat(100));
    });

    it("closes the tools also when the turn fails", async () => {
        const { run, closed } = setup({ stream: async function* () { throw new Error("connection lost"); } });

        await run();

        expect(closed()).toBe(1);
    });

    it("logs no error object, only its text", async () => {
        const logged = jest.spyOn(console, "error").mockImplementation(() => {});
        const { run } = setup({ toolset: Object.assign(new Error("Request failed"), { response: { status: 500 }, config: { headers: { "x-herp-user-token": "made-up-token" } } }) });

        await run();

        expect(JSON.stringify(logged.mock.calls)).not.toContain("made-up-token");
        expect(logged.mock.calls.flat().every((value) => typeof value === "string")).toBe(true);
    });
});

describe("runTurn: a setup call that never answers", () => {

    beforeEach(() => {
        jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    /** Starts three more turns of the caller: they all fit when the ended turn holds no running place. */
    const startsThree = (store: ITurnStore) => [1, 2, 3].map(() => "refused" in store.start({ caller: ANNA, tenant: "t1", question: "Hi", history: [] }));

    it.each(["provider", "connectTools", "userLabel"] as const)("a stop ends the turn while %s hangs, as stopped, and frees its running place", async (call) => {
        const { run, store, turn, events, signals } = setup({ hang: call });

        const running = run();
        await until(() => signals.has(call));
        store.stop(turn);
        await running;

        expect(await events()).toEqual([{ seq: 0, type: "done", state: "stopped" }]);
        expect(startsThree(store)).toEqual([false, false, false]);
    });

    it("the time budget ends the turn while the provider hangs, as an error, and frees its running place", async () => {
        const { run, store, events } = setup({ hang: "provider" });

        await run({ ...LIMITS, budgetMs: 40 });

        expect(await events()).toEqual([
            { seq: 0, type: "error", message: "No final answer within 0.04 seconds." },
            { seq: 1, type: "done", state: "error" },
        ]);
        expect(startsThree(store)).toEqual([false, false, false]);
    });

    it("a token that runs out ends the turn while the tools hang, as stopped", async () => {
        const { run, pass, events, signals } = setup({ hang: "connectTools" });

        const running = run();
        await until(() => signals.has("connectTools"));
        pass(101_000);
        await running;

        expect(await events()).toEqual([{ seq: 0, type: "done", state: "stopped" }]);
    });

    it("hands each setup call a signal that fires when the turn is stopped", async () => {
        const { run, store, turn, signals } = setup({ hang: "userLabel" });

        const running = run();
        await until(() => signals.has("userLabel"));
        expect([...signals.values()].some((signal) => signal.aborted)).toBe(false);
        store.stop(turn);
        await running;

        expect([...signals.keys()]).toEqual(["provider", "connectTools", "userLabel"]);
        expect([...signals.values()].every((signal) => signal.aborted)).toBe(true);
    });

    it("closes tools that are handed out after the stop", async () => {
        let handOut: (toolset: IMcpToolset) => void = () => {};
        let closed = 0;
        const { run, store, turn, signals } = setup({ lateToolset: new Promise<IMcpToolset>((resolve) => { handOut = resolve; }) });

        const running = run();
        await until(() => signals.has("connectTools"));
        store.stop(turn);
        await running;
        handOut({ tools: {}, titles: new Map(), close: async () => { closed++; } });
        await until(() => closed === 1);

        expect(closed).toBe(1);
    });
});

describe("streamChat", () => {

    const usage = {
        inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 5, text: 5, reasoning: undefined },
    };

    it("runs the real streamText: a tool call, its result and the answer", async () => {
        const model = new MockLanguageModelV4({
            doStream: [
                {
                    stream: simulateReadableStream({ chunks: [
                        { type: "tool-call" as const, toolCallId: "c-1", toolName: "findOrders", input: "{}" },
                        { type: "finish" as const, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage },
                    ] }),
                },
                {
                    stream: simulateReadableStream({ chunks: [
                        { type: "text-start" as const, id: "1" },
                        { type: "text-delta" as const, id: "1", delta: "Three " },
                        { type: "text-delta" as const, id: "1", delta: "orders." },
                        { type: "text-end" as const, id: "1" },
                        { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
                    ] }),
                },
            ],
        });
        const tools: ToolSet = { findOrders: dynamicTool({ inputSchema: jsonSchema<unknown>({ type: "object" }), execute: async () => "3 orders" }) };
        const { run, events } = setup({
            toolset: { tools, titles: new Map([["findOrders", "Find orders"]]), close: async () => {} },
            stream: (request) => streamChat({ ...request, model }),
        });

        await run();

        expect(await events()).toEqual([
            { seq: 0, type: "tool", callId: "c-1", title: "Find orders", state: "running" },
            { seq: 1, type: "tool", callId: "c-1", title: "Find orders", state: "done" },
            { seq: 2, type: "text", text: "Three " },
            { seq: 3, type: "text", text: "orders." },
            { seq: 4, type: "done", state: "done" },
        ]);
        expect(model.doStreamCalls[0].prompt[0]).toMatchObject({ role: "system" });
    });

    it("parts the text before and after a tool call of the real streamText with a blank line", async () => {
        const model = new MockLanguageModelV4({
            doStream: [
                {
                    stream: simulateReadableStream({ chunks: [
                        { type: "text-start" as const, id: "1" },
                        { type: "text-delta" as const, id: "1", delta: "I will look up the orders." },
                        { type: "text-end" as const, id: "1" },
                        { type: "tool-call" as const, toolCallId: "c-1", toolName: "findOrders", input: "{}" },
                        { type: "finish" as const, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage },
                    ] }),
                },
                {
                    stream: simulateReadableStream({ chunks: [
                        { type: "text-start" as const, id: "1" },
                        { type: "text-delta" as const, id: "1", delta: "Order 4711 is open." },
                        { type: "text-end" as const, id: "1" },
                        { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
                    ] }),
                },
            ],
        });
        const tools: ToolSet = { findOrders: dynamicTool({ inputSchema: jsonSchema<unknown>({ type: "object" }), execute: async () => "4711" }) };
        const { run, events } = setup({
            toolset: { tools, titles: new Map([["findOrders", "Find orders"]]), close: async () => {} },
            stream: (request) => streamChat({ ...request, model }),
        });

        await run();

        expect(answerOf(await events())).toBe("I will look up the orders.\n\nOrder 4711 is open.");
        expect((await events()).at(-1)).toMatchObject({ type: "done", state: "done" });
    });

    it("ends with the error of a provider that fails in the real streamText", async () => {
        const model = new MockLanguageModelV4({ doStream: async () => { throw new Error("401 wrong key"); } });
        const { run, events } = setup({ stream: (request) => streamChat({ ...request, model }) });

        await run();

        expect(await events()).toEqual([{ seq: 0, type: "error", message: "401 wrong key" }, { seq: 1, type: "done", state: "error" }]);
    });

    it("ends with an error when the real streamText stops at the step limit with tools still called", async () => {
        const model = new MockLanguageModelV4({
            doStream: async () => ({
                stream: simulateReadableStream({ chunks: [
                    { type: "tool-call" as const, toolCallId: "c-1", toolName: "findOrders", input: "{}" },
                    { type: "finish" as const, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage },
                ] }),
            }),
        });
        let runs = 0;
        const tools: ToolSet = { findOrders: dynamicTool({ inputSchema: jsonSchema<unknown>({ type: "object" }), execute: async () => { runs++; return "3 orders"; } }) };
        const { run, events } = setup({
            toolset: { tools, titles: new Map(), close: async () => {} },
            stream: (request) => streamChat({ ...request, model }),
        });

        await run({ ...LIMITS, maxSteps: 2 });

        expect(model.doStreamCalls).toHaveLength(2);
        // The last turn offers no tool: the call the model makes there anyway does not run.
        expect(runs).toBe(1);
        expect((await events()).slice(-2)).toEqual([
            { seq: 2, type: "error", message: "The assistant did not finish within 2 steps: it was still using tools." },
            { seq: 3, type: "done", state: "error" },
        ]);
    });

    it("offers no tool on the last allowed turn of the real streamText, so the model answers in text", async () => {
        const model = new MockLanguageModelV4({
            doStream: [
                {
                    stream: simulateReadableStream({ chunks: [
                        { type: "tool-call" as const, toolCallId: "c-1", toolName: "findOrders", input: "{}" },
                        { type: "finish" as const, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage },
                    ] }),
                },
                {
                    stream: simulateReadableStream({ chunks: [
                        { type: "text-start" as const, id: "1" },
                        { type: "text-delta" as const, id: "1", delta: "Three orders." },
                        { type: "text-end" as const, id: "1" },
                        { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
                    ] }),
                },
            ],
        });
        const tools: ToolSet = { findOrders: dynamicTool({ inputSchema: jsonSchema<unknown>({ type: "object" }), execute: async () => "3 orders" }) };
        const { run, events } = setup({
            toolset: { tools, titles: new Map(), close: async () => {} },
            stream: (request) => streamChat({ ...request, model }),
        });

        await run({ ...LIMITS, maxSteps: 2 });

        expect(model.doStreamCalls.map((call) => call.toolChoice?.type)).toEqual(["auto", "none"]);
        expect(model.doStreamCalls[1].tools?.map((tool) => tool.name)).toEqual(["findOrders"]);
        expect((await events()).at(-1)).toMatchObject({ type: "done", state: "done" });
    });

    it("stops the real streamText through the signal", async () => {
        const model = new MockLanguageModelV4({
            doStream: {
                stream: simulateReadableStream({ chunkDelayInMs: 30, chunks: [
                    { type: "text-start" as const, id: "1" },
                    { type: "text-delta" as const, id: "1", delta: "Three " },
                    { type: "text-delta" as const, id: "1", delta: "orders." },
                    { type: "text-delta" as const, id: "1", delta: " And more." },
                    { type: "text-end" as const, id: "1" },
                    { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
                ] }),
            },
        });
        const { run, store, turn, events } = setup({ stream: (request) => streamChat({ ...request, model }) });

        const running = run();
        await until(async () => (await events()).length >= 1);
        store.stop(turn);
        await running;

        expect((await events()).at(-1)).toMatchObject({ type: "done", state: "stopped" });
    });
});
