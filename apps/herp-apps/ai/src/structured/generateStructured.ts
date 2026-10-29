import { generateText, jsonSchema, Output } from "ai";
import type { LanguageModel, ModelMessage, OutputInterface } from "ai";
import { Ajv } from "ajv";
import type { JsonSchema } from "./outputSchema.js";

/**
 * @file One model call with a validated answer. Without a schema the answer is the text; with one,
 * the schema always travels in the instructions, the answer is parsed and checked with ajv here,
 * and an answer that does not validate gets one repair round with the errors; a second miss fails.
 * Whether the provider also enforces the format depends on thinking: an enforced format applies
 * from the first token and leaves a model no room to think, so it is only asked for when thinking
 * is off.
 */

/** How much the model thinks before it answers (the AI SDK's levels the node offers). */
export type Reasoning = "none" | "low" | "medium" | "high";

export interface IGenerateRequest {
    model: LanguageModel;
    prompt: string;
    instructions?: string;
    /** The JSON Schema of the answer object; absent → the answer is plain text. */
    schema?: JsonSchema;
    temperature?: number;
    maxOutputTokens?: number;
    /** Absent → the provider's default. */
    reasoning?: Reasoning;
}

export interface IUsage {
    inputTokens?: number;
    outputTokens?: number;
}

export interface IGenerateResult {
    /** The validated object, or the text when no schema was given. */
    result: unknown;
    /** The model's raw answer. */
    text: string;
    usage: IUsage;
    /** The first answer failed validation and the repair round fixed it. */
    repaired: boolean;
}

type Validate = (value: unknown) => { success: true; value: unknown } | { success: false; error: Error };

/** A validator for `schema`: drops `null` from optional properties (models like to say "unknown"
 *  that way), then checks the rest with ajv. */
export function validatorFor(schema: JsonSchema): Validate {
    const ajv = new Ajv({ allErrors: true, strict: false });
    const check = ajv.compile(schema);
    return (value) => {
        const cleaned = dropOptionalNulls(value, schema);
        if (check(cleaned)) return { success: true, value: cleaned };
        return { success: false, error: new Error(ajv.errorsText(check.errors, { dataVar: "answer" })) };
    };
}

function dropOptionalNulls(value: unknown, schema: JsonSchema): unknown {
    if (Array.isArray(value)) {
        const items = schema.items as JsonSchema | undefined;
        return items ? value.map((entry) => dropOptionalNulls(entry, items)) : value;
    }
    const properties = schema.properties as Record<string, JsonSchema> | undefined;
    if (!value || typeof value !== "object" || !properties) return value;
    const required = new Set(Array.isArray(schema.required) ? schema.required as string[] : []);
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        if (entry === null && !required.has(key)) continue;
        out[key] = properties[key] ? dropOptionalNulls(entry, properties[key]) : entry;
    }
    return out;
}

/** Parses an answer and validates it. A free answer may wrap the object in a code fence or a
 *  sentence; the object is what lies between the first `{` and the last `}`. */
export function checkAnswer(text: string, validate: Validate): ReturnType<Validate> {
    const unfenced = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const start = unfenced.indexOf("{");
    const end = unfenced.lastIndexOf("}");
    if (start < 0 || end < start) {
        return { success: false, error: new Error(unfenced ? "the answer is not a JSON object" : "the answer is empty") };
    }
    let value: unknown;
    try {
        value = JSON.parse(unfenced.slice(start, end + 1));
    } catch (error) {
        return { success: false, error: new Error(`the answer is not valid JSON (${error instanceof Error ? error.message : String(error)})`) };
    }
    return validate(value);
}

function formatInstruction(schema: JsonSchema): string {
    return "Answer with exactly one JSON object that matches this JSON Schema, and nothing else — no text "
        + "around it, no code fence. Leave out optional properties you cannot fill.\n"
        + JSON.stringify(schema);
}

/** The provider's format enforcement alone: parsing stays here, because the SDK's object output
 *  throws before the answer can be read from where some servers put it (see answerText). */
function enforcedFormat(schema: JsonSchema): OutputInterface<string, string, never> {
    return {
        name: "json",
        responseFormat: Output.object({ schema: jsonSchema<unknown>(schema), name: "result" }).responseFormat,
        parseCompleteOutput: async ({ text }) => text,
        parsePartialOutput: async ({ text }) => ({ partial: text }),
        createElementStreamTransform: () => undefined,
    };
}

/** The answer. LM Studio puts an enforced answer of a thinking model into the reasoning field and
 *  leaves the text empty; an enforced format is the answer wherever it lands. */
function answerText(answer: { text: string; reasoningText?: string }, enforced: boolean): string {
    const text = answer.text.trim();
    return text || !enforced ? text : (answer.reasoningText ?? "").trim();
}

function usageOf(...usages: Array<{ inputTokens?: number; outputTokens?: number } | undefined>): IUsage {
    const sum = (key: keyof IUsage) => usages.reduce<number | undefined>(
        (total, usage) => usage?.[key] === undefined ? total : (total ?? 0) + (usage[key] ?? 0), undefined);
    return { inputTokens: sum("inputTokens"), outputTokens: sum("outputTokens") };
}

/** Asks the model once (twice with the repair round) and returns its validated answer. */
export async function generateStructured(request: IGenerateRequest): Promise<IGenerateResult> {
    const { model, prompt, schema, temperature, maxOutputTokens, reasoning } = request;
    const settings = { temperature, maxOutputTokens, ...(reasoning && { reasoning }) };
    if (!schema) {
        const answer = await generateText({ model, instructions: request.instructions, prompt, ...settings });
        return { result: answer.text, text: answer.text, usage: usageOf(answer.totalUsage), repaired: false };
    }

    const validate = validatorFor(schema);
    const instructions = [request.instructions, formatInstruction(schema)].filter((part) => !!part).join("\n\n");
    const enforced = reasoning === "none";
    const output = enforced ? enforcedFormat(schema) : undefined;

    const first = await generateText({ model, instructions, prompt, output, ...settings });
    const firstText = answerText(first, enforced);
    const firstCheck = checkAnswer(firstText, validate);
    if (firstCheck.success) {
        return { result: firstCheck.value, text: firstText, usage: usageOf(first.totalUsage), repaired: false };
    }

    const messages: ModelMessage[] = [
        { role: "user", content: prompt },
        { role: "assistant", content: firstText },
        { role: "user", content: `That answer is not valid: ${firstCheck.error.message}. Answer again with the corrected JSON object only.` },
    ];
    const second = await generateText({ model, instructions, messages, output, ...settings });
    const secondText = answerText(second, enforced);
    const secondCheck = checkAnswer(secondText, validate);
    if (!secondCheck.success) {
        throw new Error(`The model's answer does not match the output schema: ${secondCheck.error.message}`);
    }
    return { result: secondCheck.value, text: secondText, usage: usageOf(first.totalUsage, second.totalUsage), repaired: true };
}
