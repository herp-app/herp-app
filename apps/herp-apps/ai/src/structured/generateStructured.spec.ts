import { describe, expect, it } from "@jest/globals";
import { MockLanguageModelV4 } from "ai/test";
import type { JsonSchema } from "./outputSchema.js";
import { generateStructured, validatorFor } from "./generateStructured.js";

/**
 * @file Specs of the validated model call: a plain text answer, a free or an enforced object answer
 * (enforced only with thinking off, read from the reasoning field where LM Studio puts it), optional
 * nulls dropped, one repair round that fixes a wrong answer, and a second miss that fails.
 */

const SCHEMA: JsonSchema = {
    type: "object",
    properties: {
        customer: { type: "string" },
        amount: { type: "number" },
        note: { type: "string" },
    },
    required: ["customer", "amount"],
    additionalProperties: false,
};

function answer(text: string, reasoning?: string) {
    return {
        content: [
            ...(reasoning === undefined ? [] : [{ type: "reasoning" as const, text: reasoning }]),
            ...(text ? [{ type: "text" as const, text }] : []),
        ],
        finishReason: { unified: "stop" as const, raw: undefined },
        usage: {
            inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
            outputTokens: { total: 5, text: 5, reasoning: undefined },
        },
        warnings: [],
    };
}

describe("generateStructured", () => {

    it("returns the text when there is no schema", async () => {
        const model = new MockLanguageModelV4({ doGenerate: answer("Hello there") });

        const result = await generateStructured({ model, prompt: "Say hello" });

        expect(result).toEqual({ result: "Hello there", text: "Hello there", usage: { inputTokens: 10, outputTokens: 5 }, repaired: false });
    });

    it("leaves the answer free for the model to think, with the schema in the instructions", async () => {
        const model = new MockLanguageModelV4({ doGenerate: answer('{"customer":"Acme","amount":12.5}', "The order says 12.50.") });

        const result = await generateStructured({ model, prompt: "Read the order", instructions: "Be exact.", schema: SCHEMA, reasoning: "high" });

        expect(result).toMatchObject({ result: { customer: "Acme", amount: 12.5 }, repaired: false });
        const call = model.doGenerateCalls[0];
        expect(call.responseFormat?.type).not.toBe("json");
        expect(call.reasoning).toBe("high");
        const system = call.prompt.find((message) => message.role === "system");
        expect(system?.content).toContain("Be exact.");
        expect(system?.content).toContain('"customer"');
    });

    it("reads the object out of a code fence or a sentence around it", async () => {
        const model = new MockLanguageModelV4({ doGenerate: answer('Here it is:\n```json\n{"customer":"Acme","amount":1}\n```') });

        const result = await generateStructured({ model, prompt: "Read the order", schema: SCHEMA });

        expect(result.result).toEqual({ customer: "Acme", amount: 1 });
    });

    it("has the provider enforce the format when thinking is off", async () => {
        const model = new MockLanguageModelV4({ doGenerate: answer('{"customer":"Acme","amount":2}') });

        const result = await generateStructured({ model, prompt: "Read the order", schema: SCHEMA, reasoning: "none" });

        expect(result.result).toEqual({ customer: "Acme", amount: 2 });
        expect(model.doGenerateCalls[0].responseFormat).toMatchObject({ type: "json", schema: SCHEMA });
        expect(model.doGenerateCalls[0].reasoning).toBe("none");
    });

    it("takes an enforced answer from the reasoning field when the text is empty (LM Studio)", async () => {
        const model = new MockLanguageModelV4({ doGenerate: answer("", '{"customer":"Acme","amount":3}') });

        const result = await generateStructured({ model, prompt: "Read the order", schema: SCHEMA, reasoning: "none" });

        expect(result).toMatchObject({ result: { customer: "Acme", amount: 3 }, repaired: false });
    });

    it("never takes a free answer's thoughts for the answer", async () => {
        const model = new MockLanguageModelV4({
            doGenerate: [answer("", '{"customer":"Thought","amount":0}'), answer('{"customer":"Acme","amount":4}')],
        });

        const result = await generateStructured({ model, prompt: "Read the order", schema: SCHEMA });

        expect(result).toMatchObject({ result: { customer: "Acme", amount: 4 }, repaired: true });
        expect(JSON.stringify(model.doGenerateCalls[1].prompt)).toContain("the answer is empty");
    });

    it("drops null from optional fields", async () => {
        const model = new MockLanguageModelV4({ doGenerate: answer('{"customer":"Acme","amount":3,"note":null}') });

        const result = await generateStructured({ model, prompt: "Read the order", schema: SCHEMA });

        expect(result.result).toEqual({ customer: "Acme", amount: 3 });
    });

    it("repairs an answer that does not validate, with the validation errors", async () => {
        const model = new MockLanguageModelV4({
            doGenerate: [answer('{"customer":"Acme","amount":"twelve"}'), answer('{"customer":"Acme","amount":12}')],
        });

        const result = await generateStructured({ model, prompt: "Read the order", schema: SCHEMA });

        expect(result).toMatchObject({ result: { customer: "Acme", amount: 12 }, repaired: true, usage: { inputTokens: 20, outputTokens: 10 } });
        const repair = model.doGenerateCalls[1].prompt;
        expect(repair.map((message) => message.role)).toEqual(["system", "user", "assistant", "user"]);
        expect(JSON.stringify(repair[3].content)).toContain("answer/amount must be number");
    });

    it("fails when the repaired answer is still wrong", async () => {
        const model = new MockLanguageModelV4({ doGenerate: [answer("not json"), answer('{"customer":"Acme"}')] });

        await expect(generateStructured({ model, prompt: "Read the order", schema: SCHEMA }))
            .rejects.toThrow("The model's answer does not match the output schema: answer must have required property 'amount'");
    });
});

describe("validatorFor", () => {

    it("keeps required nulls for ajv to refuse", () => {
        const validate = validatorFor(SCHEMA);

        expect(validate({ customer: null, amount: 1 })).toMatchObject({ success: false });
        expect(validate({ customer: "Acme", amount: 1, extra: true })).toMatchObject({ success: false });
    });
});
