import { describe, expect, it } from "@jest/globals";
import type { IAppNodeConfiguration } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { LanguageModel, ToolSet } from "ai";
import type { IGenerateRequest } from "../structured/generateStructured.js";
import type { IAiPromptConfig, IAiPromptInputs, IAiPromptOutputs } from "./aiPromptNode.js";
import { buildPrompt, NODE_BUDGET_MS, registerAiPromptNode } from "./aiPromptNode.js";

/**
 * @file Specs of the AI Prompt node: what it hands the model call from the engine request (provider,
 * model, schema, options), what it refuses, how the prompt is built, and how it connects the selected
 * tools as the job's user: when it does not, what it closes, where the token never goes, and that
 * its budget starts before anything else and reaches the tool connection and the model call.
 */

type Handler = Parameters<HerpAppNode<IAiPromptInputs, IAiPromptOutputs, IAiPromptConfig>["onExecute"]>[0];
type Request = Parameters<Handler>[0];

const PROFILE = { hid: "Content__ai__aiProvider.1", name: "LM Studio", adapter: "openai-compatible" as const, baseUrl: "http://x/v1", defaultModel: "qwen3-8b" };

const PROVIDER = "Content__ai__aiProvider.1";
const TOKEN = "made-up-user-token";
const FIND = "Content__mcp__aiTask.1";
const LIST = "Content__mcp__aiTask.2";
const TOOLS = { findCustomer: { description: "Find a customer" } } as unknown as ToolSet;

const E1 = 'Node "aiPrompt": its tools run as the job\'s user, but herp sent no user token. Update the AI app so it may act as the user, and run the job as a person.';
const E6 = (count: number) => `Node "aiPrompt": none of its ${count} tools can be used. The job's user may not read their targets, `
    + "or the tasks are disabled, deleted, of a kind without a tool, lists without filter fields, or have a target the MCP Server app cannot name (see its log).";
const E8 = 'Node "aiPrompt": no final answer within 295 seconds.';

interface ISetupOptions {
    /** What the tool connection offers. */
    tools?: ToolSet;
    connectError?: Error;
    generateError?: Error;
    budget?: AbortSignal;
}

function setup(options: ISetupOptions = {}) {
    let handler: Handler | undefined;
    let registered: IAppNodeConfiguration | undefined;
    const host = {
        node: <TInputs, TOutputs extends Record<string, unknown>, TConfig>(configuration: IAppNodeConfiguration) => {
            registered = configuration;
            return ({ onExecute: (callback: Handler) => { handler = callback; } }) as unknown as HerpAppNode<TInputs, TOutputs, TConfig>;
        },
    };
    const requests: IGenerateRequest[] = [];
    const models: Array<string | undefined> = [];
    const providerReads: unknown[][] = [];
    const connects: Array<[string, string[]]> = [];
    const connectSignals: Array<AbortSignal | undefined> = [];
    const events: string[] = [];
    /** When the budget and the provider read start, apart from `events`, which other specs pin exactly. */
    const order: string[] = [];
    const budget = options.budget ?? new AbortController().signal;
    registerAiPromptNode(host, {
        loadProvider: async (...args) => {
            order.push("provider");
            providerReads.push(args);
            return { ...PROFILE, hid: args[0] };
        },
        languageModel: (_profile, modelId) => {
            models.push(modelId);
            return {} as LanguageModel;
        },
        generate: async (request) => {
            requests.push(request);
            events.push("generate");
            if (options.generateError) throw options.generateError;
            return { result: { customer: "Acme" }, text: '{"customer":"Acme"}', usage: { inputTokens: 3, outputTokens: 2 }, repaired: false };
        },
        connectTools: async (userToken, taskHids, signal) => {
            connects.push([userToken, taskHids]);
            connectSignals.push(signal);
            events.push("connect");
            if (options.connectError) throw options.connectError;
            return {
                tools: options.tools ?? TOOLS,
                titles: new Map(),
                close: async () => {
                    events.push("close");
                },
            };
        },
        budgetSignal: () => {
            order.push("budget");
            return budget;
        },
    });
    return {
        registered: () => registered!,
        run: (request: Partial<Request>) => handler!({
            jobId: "job-1", nodeId: "ask", idempotencyKey: "job-1:ask", callback: { jobId: "job-1", token: "t" },
            config: {}, inputs: {}, ...request,
        } as Request),
        requests,
        models,
        providerReads,
        connects,
        connectSignals,
        events,
        order,
        budget,
    };
}

describe("aiPrompt node", () => {

    it("asks the provider's default model with the schema and options of the node", async () => {
        const { run, requests, models } = setup();

        const result = await run({
            config: {
                provider: " Content__ai__aiProvider.1 ",
                outputSchema: { customer: { _hid: "Field.c", type: "field", bundle: "B", name: "customer", label: "Customer", fieldType: "string" } },
                thinking: "low",
                temperature: 0.2,
                maxTokens: 400,
            },
            inputs: { prompt: "Who ordered?", instructions: " Answer briefly. ", context: { number: "A-1" } },
        });

        expect(result).toEqual({ outputs: { result: { customer: "Acme" }, text: '{"customer":"Acme"}', model: "qwen3-8b", usage: { inputTokens: 3, outputTokens: 2 } } });
        expect(models).toEqual(["qwen3-8b"]);
        expect(requests[0]).toMatchObject({
            prompt: 'Who ordered?\n\nData:\n{\n  "number": "A-1"\n}',
            instructions: "Answer briefly.",
            schema: { type: "object", required: ["customer"] },
            temperature: 0.2,
            maxOutputTokens: 400,
            reasoning: "low",
        });
    });

    it("leaves thinking to the model when the level is empty or unknown", async () => {
        const { run, requests } = setup();

        await run({ config: { provider: "Content__ai__aiProvider.1" }, inputs: { prompt: "Hi" } });
        await run({ config: { provider: "Content__ai__aiProvider.1", thinking: "extreme" }, inputs: { prompt: "Hi" } });

        expect(requests.map((request) => request.reasoning)).toEqual([undefined, undefined]);
    });

    it("uses the model the node names and asks for text without a schema", async () => {
        const { run, requests, models } = setup();

        const result = await run({ config: { provider: "Content__ai__aiProvider.1", model: "llama-3" }, inputs: { prompt: "Hi" } });

        expect(models).toEqual(["llama-3"]);
        expect(requests[0].schema).toBeUndefined();
        expect(result).toMatchObject({ outputs: { model: "llama-3" } });
    });

    it("refuses a run without a provider or a prompt", async () => {
        const { run } = setup();

        await expect(run({ inputs: { prompt: "Hi" } })).rejects.toThrow(/a provider is required/);
        await expect(run({ config: { provider: "Content__ai__aiProvider.1" }, inputs: { prompt: "  " } })).rejects.toThrow(/the prompt is empty/);
    });

    it("gives the prompt inputs the app's markdown widget, whose pills keep line breaks", () => {
        const { registered } = setup();

        expect(registered().inputs?.prompt.defaultInputWidget).toBe("FieldWidget.6ae1ccbf0cd4d7012bc8aa49");
        expect(registered().inputs?.instructions.defaultInputWidget).toBe("FieldWidget.6ae1ccbf0cd4d7012bc8aa49");
        expect(registered().configuration?.outputSchema.fieldType).toBe("schema");
        expect(registered().configuration?.thinking).toMatchObject({ fieldType: "enumeration", items: { none: "Off", high: "High" } });
        expect(registered().outputSchemaFrom).toEqual({ result: "outputSchema" });
    });
});

describe("aiPrompt node with tools", () => {

    it("connects as the job's user with the selected tasks and hands the model their tools", async () => {
        const { run, connects, requests, events } = setup();

        const result = await run({
            config: { provider: PROVIDER, tools: [FIND, "", FIND, "  ", { _hid: LIST }, { _hid: FIND }], maxSteps: 4 },
            inputs: { prompt: "Who ordered?" },
            userToken: TOKEN,
        });

        expect(connects).toEqual([[TOKEN, [FIND, LIST]]]);
        expect(requests[0].tools).toBe(TOOLS);
        expect(requests[0].maxSteps).toBe(4);
        expect(events).toEqual(["connect", "generate", "close"]);
        expect(result).toEqual({ outputs: { result: { customer: "Acme" }, text: '{"customer":"Acme"}', model: "qwen3-8b", usage: { inputTokens: 3, outputTokens: 2 } } });
    });

    it("fails with tools but no token, before connecting or asking the model", async () => {
        const { run, connects, requests } = setup();

        await expect(run({ config: { provider: PROVIDER, tools: [FIND] }, inputs: { prompt: "Hi" } })).rejects.toThrow(new Error(E1));

        expect(connects).toEqual([]);
        expect(requests).toEqual([]);
    });

    it("makes no connection without selected tools, even with a token", async () => {
        const { run, connects, requests } = setup();

        await run({ config: { provider: PROVIDER }, inputs: { prompt: "Hi" }, userToken: TOKEN });
        await run({ config: { provider: PROVIDER, tools: [] }, inputs: { prompt: "Hi" }, userToken: TOKEN });
        await run({ config: { provider: PROVIDER, tools: ["", "  "], maxSteps: 4 }, inputs: { prompt: "Hi" } });

        expect(connects).toEqual([]);
        expect(requests).toHaveLength(3);
        for (const request of requests) {
            expect(request).not.toHaveProperty("tools");
            expect(request).not.toHaveProperty("maxSteps");
        }
    });

    it("reads the provider with the app's service in all cases: the token never reaches it", async () => {
        const noTools = setup();
        await noTools.run({ config: { provider: PROVIDER }, inputs: { prompt: "Hi" }, userToken: TOKEN });
        expect(noTools.providerReads).toEqual([[PROVIDER]]);

        const withTools = setup();
        await withTools.run({ config: { provider: PROVIDER, tools: [FIND] }, inputs: { prompt: "Hi" }, userToken: TOKEN });
        expect(withTools.providerReads).toEqual([[PROVIDER]]);

        const noToken = setup();
        await expect(noToken.run({ config: { provider: PROVIDER, tools: [FIND] }, inputs: { prompt: "Hi" } })).rejects.toThrow(new Error(E1));
        expect(noToken.providerReads).toEqual([[PROVIDER]]);
    });

    it("fails when the user may use none of the tools, without a model call, and closes", async () => {
        const { run, requests, events } = setup({ tools: {} });

        await expect(run({ config: { provider: PROVIDER, tools: [FIND, LIST, FIND] }, inputs: { prompt: "Hi" }, userToken: TOKEN }))
            .rejects.toThrow(new Error(E6(2)));

        expect(requests).toEqual([]);
        expect(events).toEqual(["connect", "close"]);
    });

    it("closes the connection when the model call fails, and keeps its reason", async () => {
        const { run, events } = setup({ generateError: new Error("The model did not finish within 5 steps: it was still calling tools (searchOrders ×5).") });

        await expect(run({ config: { provider: PROVIDER, tools: [FIND] }, inputs: { prompt: "Hi" }, userToken: TOKEN }))
            .rejects.toThrow(new Error("The model did not finish within 5 steps: it was still calling tools (searchOrders ×5)."));

        expect(events).toEqual(["connect", "generate", "close"]);
    });

    it("passes on the reason a connection was refused, without a model call", async () => {
        const { run, requests } = setup({ connectError: new Error("The MCP Server app is not installed, or older than 1.2.0.") });

        await expect(run({ config: { provider: PROVIDER, tools: [FIND] }, inputs: { prompt: "Hi" }, userToken: TOKEN }))
            .rejects.toThrow(new Error("The MCP Server app is not installed, or older than 1.2.0."));

        expect(requests).toEqual([]);
    });

    it("keeps the token out of the model request and the outputs", async () => {
        const { run, requests } = setup();

        const result = await run({
            config: { provider: PROVIDER, tools: [FIND] },
            inputs: { prompt: "Hi", instructions: "Be brief.", context: { number: "A-1" } },
            userToken: TOKEN,
        });

        expect(requests).toHaveLength(1);
        expect(JSON.stringify(requests[0])).not.toContain(TOKEN);
        expect(JSON.stringify(result)).not.toContain(TOKEN);
    });

    it("limits the steps: empty allows 5, then whole numbers from 2 to 20", async () => {
        const { run, requests } = setup();

        for (const maxSteps of [undefined, 1, 99, 3.7, 2, 20]) {
            await run({ config: { provider: PROVIDER, tools: [FIND], maxSteps }, inputs: { prompt: "Hi" }, userToken: TOKEN });
        }

        expect(requests.map((request) => request.maxSteps)).toEqual([5, 2, 20, 3, 2, 20]);
    });

    it("gives the model call the budget's signal, with and without tools", async () => {
        const { run, requests, budget } = setup();

        await run({ config: { provider: PROVIDER }, inputs: { prompt: "Hi" } });
        await run({ config: { provider: PROVIDER, tools: [FIND] }, inputs: { prompt: "Hi" }, userToken: TOKEN });

        expect(requests).toHaveLength(2);
        for (const request of requests) expect(request.abortSignal).toBe(budget);
    });

    it("connects the tools with the budget's signal, so a hung connect ends with the budget too", async () => {
        const { run, connectSignals, budget } = setup();

        await run({ config: { provider: PROVIDER, tools: [FIND] }, inputs: { prompt: "Hi" }, userToken: TOKEN });

        expect(connectSignals).toEqual([budget]);
    });

    it("starts the budget before the provider read, so a slow read still ends before the engine's timeout", async () => {
        const { run, order } = setup();

        await run({ config: { provider: PROVIDER, tools: [FIND] }, inputs: { prompt: "Hi" }, userToken: TOKEN });

        expect(order).toEqual(["budget", "provider"]);
    });

    it("reports a spent budget as such, with and without tools, and closes", async () => {
        const options = { budget: AbortSignal.abort(), generateError: new Error("This operation was aborted") };
        const noTools = setup(options);
        await expect(noTools.run({ config: { provider: PROVIDER }, inputs: { prompt: "Hi" } })).rejects.toThrow(new Error(E8));

        const withTools = setup(options);
        await expect(withTools.run({ config: { provider: PROVIDER, tools: [FIND] }, inputs: { prompt: "Hi" }, userToken: TOKEN }))
            .rejects.toThrow(new Error(E8));
        expect(withTools.events).toEqual(["connect", "generate", "close"]);
    });

    it("keeps a failure's own reason while the budget lasts", async () => {
        const { run } = setup({ generateError: new Error("rate limited") });

        await expect(run({ config: { provider: PROVIDER }, inputs: { prompt: "Hi" } })).rejects.toThrow(new Error("rate limited"));
    });

    it("registers the fields and a budget that ends before the engine's timeout", () => {
        const { registered } = setup();

        expect(registered().configuration?.tools).toMatchObject({
            fieldType: "multiple",
            optional: true,
            items: { fieldType: "reference", reference: { type: "Content__mcp__aiTask" } },
        });
        expect(registered().configuration?.tools.description).toContain("as narrow as the least trusted author");
        expect(registered().configuration?.maxSteps).toMatchObject({ fieldType: "number", optional: true, options: { min: 2, max: 20 } });
        // Reaching the limit with a final answer succeeds: only a model still calling tools fails.
        expect(registered().configuration?.maxSteps.description)
            .toBe("Model turns with tools, the final answer included; empty allows 5. A model still calling tools then fails the node");
        expect(registered().timeout).toBe(300_000);
        expect(NODE_BUDGET_MS).toBe(295_000);
    });
});

describe("buildPrompt", () => {

    it("appends data as JSON and keeps a prompt without data as it is", () => {
        expect(buildPrompt(" Summarize ", undefined)).toBe("Summarize");
        expect(buildPrompt("Summarize", "plain text")).toBe("Summarize\n\nData:\nplain text");
        expect(buildPrompt("Summarize", { a: 1 })).toBe('Summarize\n\nData:\n{\n  "a": 1\n}');
    });
});
