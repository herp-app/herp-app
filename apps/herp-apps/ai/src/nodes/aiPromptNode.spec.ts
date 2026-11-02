import { describe, expect, it } from "@jest/globals";
import type { IAppNodeConfiguration } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { LanguageModel } from "ai";
import type { IGenerateRequest } from "../structured/generateStructured.js";
import type { IAiPromptConfig, IAiPromptInputs, IAiPromptOutputs } from "./aiPromptNode.js";
import { buildPrompt, registerAiPromptNode } from "./aiPromptNode.js";

/**
 * @file Specs of the AI Prompt node: what it hands the model call from the engine request (provider,
 * model, schema, options), what it refuses, and how the prompt is built.
 */

type Handler = Parameters<HerpAppNode<IAiPromptInputs, IAiPromptOutputs, IAiPromptConfig>["onExecute"]>[0];
type Request = Parameters<Handler>[0];

const PROFILE = { hid: "Content__ai__aiProvider.1", name: "LM Studio", adapter: "openai-compatible" as const, baseUrl: "http://x/v1", defaultModel: "qwen3-8b" };

function setup() {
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
    registerAiPromptNode(host, {
        loadProvider: async (hid) => ({ ...PROFILE, hid }),
        languageModel: (_profile, modelId) => {
            models.push(modelId);
            return {} as LanguageModel;
        },
        generate: async (request) => {
            requests.push(request);
            return { result: { customer: "Acme" }, text: '{"customer":"Acme"}', usage: { inputTokens: 3, outputTokens: 2 }, repaired: false };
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

describe("buildPrompt", () => {

    it("appends data as JSON and keeps a prompt without data as it is", () => {
        expect(buildPrompt(" Summarize ", undefined)).toBe("Summarize");
        expect(buildPrompt("Summarize", "plain text")).toBe("Summarize\n\nData:\nplain text");
        expect(buildPrompt("Summarize", { a: 1 })).toBe('Summarize\n\nData:\n{\n  "a": 1\n}');
    });
});
