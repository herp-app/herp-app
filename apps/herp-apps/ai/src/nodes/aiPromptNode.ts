import type { IAppNodeConfiguration, IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { LanguageModel } from "ai";
import type { IProviderProfile } from "../providers/providerProfile.js";
import type { IGenerateRequest, IGenerateResult, IUsage, Reasoning } from "../structured/generateStructured.js";
import { readOutputSchema, toJsonSchema } from "../structured/outputSchema.js";

/**
 * @file The workflow node "AI Prompt": sends a prompt built in the workflow (inputs with pills) to
 * the provider the node names and hands the validated answer to downstream nodes. Field contracts,
 * input normalization and the execute handler; provider lookup, model and the validated call come
 * in through the host so specs run without herp or a model.
 */

const BUNDLE = "Bundle.6ae1ccbaa552fc128ece65c6";

/** The app's widget on the core's markdown editor (config/fieldWidgets/promptText): it brings its
 *  own pills and keeps line breaks, unlike the single-line data input every other string input
 *  gets. A hid, because the core validates node fields like every field; the designer receives
 *  the widget populated. */
export const PROMPT_TEXT_WIDGET = "FieldWidget.6ae1ccbf0cd4d7012bc8aa49";

// herp-types types `defaultInputWidget` in its populated shape (the widget object); a registered
// field carries the stored shape, the hid.
const promptTextWidget = { defaultInputWidget: PROMPT_TEXT_WIDGET } as unknown as Partial<IField>;

export const NODE_NAME = "aiPrompt";

export interface IAiPromptConfig {
    /** The `aiProvider` record to ask. */
    provider?: string;
    /** The model; empty uses the provider's default. */
    model?: string;
    /** Fields of the answer object (the `schema` field's value); empty → the answer is text. */
    outputSchema?: unknown;
    /** How much the model thinks first; empty → the model's default. */
    thinking?: string;
    temperature?: number;
    maxTokens?: number;
}

const THINKING_LEVELS: Record<Reasoning, string> = { none: "Off", low: "Low", medium: "Medium", high: "High" };

function reasoningOf(value: unknown): Reasoning | undefined {
    return typeof value === "string" && value in THINKING_LEVELS ? value as Reasoning : undefined;
}

export interface IAiPromptInputs {
    prompt?: unknown;
    instructions?: unknown;
    /** Data the prompt is about — appended to the prompt as JSON. */
    context?: unknown;
}

export interface IAiPromptOutputs extends Record<string, unknown> {
    result: unknown;
    text: string;
    model: string;
    usage: IUsage;
}

/** What the node needs besides the app (mockable in specs). */
export interface IAiPromptServices {
    loadProvider(hid: string): Promise<IProviderProfile>;
    languageModel(profile: IProviderProfile, modelId?: string): LanguageModel;
    generate(request: IGenerateRequest): Promise<IGenerateResult>;
}

/** The slices of the app this node needs (mockable in specs). */
export interface IAiPromptHost {
    node<TInputs, TOutputs extends Record<string, unknown>, TConfig>(
        configuration: IAppNodeConfiguration,
    ): HerpAppNode<TInputs, TOutputs, TConfig>;
}

// Same hid scheme as the core's node fields: the designer renders node
// contracts through <Form>, whose widgets dereference `_hid`.
const field = (name: string, fieldType: string, label: string, optional = false, extra: Partial<IField> = {}): IField => ({
    _hid: `workflowNodeField.${name}`,
    type: "field", bundle: BUNDLE, name, fieldType, label, optional, ...extra,
} as IField);

function text(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function finite(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** The prompt the model gets: the prompt text, then the context data as JSON when there is any. */
export function buildPrompt(prompt: unknown, context: unknown): string {
    const body = typeof prompt === "string" ? prompt.trim() : prompt === undefined || prompt === null ? "" : JSON.stringify(prompt);
    if (context === undefined || context === null || context === "") return body;
    const data = typeof context === "string" ? context : JSON.stringify(context, null, 2);
    return `${body}\n\nData:\n${data}`;
}

/**
 * Workflow node "aiPrompt".
 *
 * SYNCHRONOUS, with a three-minute budget (local models are slow): the async protocol cannot report
 * a failed execution, and a model that does not answer, or answers outside the schema, must fail the
 * node with the reason. Nothing is kept between runs — every run reads its provider and builds its
 * model afresh.
 */
export function registerAiPromptNode(host: IAiPromptHost, services: IAiPromptServices): HerpAppNode<IAiPromptInputs, IAiPromptOutputs, IAiPromptConfig> {
    const node = host.node<IAiPromptInputs, IAiPromptOutputs, IAiPromptConfig>({
        name: NODE_NAME,
        label: "AI Prompt",
        description: "Asks an LLM provider and returns its answer, validated against the output schema",
        icon: "smart_toy",
        timeout: 180_000,
        configuration: {
            provider: field("provider", "reference", "Provider", false, {
                reference: { type: "Content__ai__aiProvider" },
                description: "The AI provider to ask",
            }),
            model: field("model", "string", "Model", true, { description: "Empty uses the provider's default model" }),
            outputSchema: field("outputSchema", "schema", "Output schema", true, {
                description: "The fields of the answer object; their descriptions tell the model what to put in. "
                    + "Empty: the answer is plain text",
            }),
            thinking: field("thinking", "enumeration", "Thinking", true, {
                items: THINKING_LEVELS,
                description: "How much the model thinks before it answers; empty uses the model's default. "
                    + "Off makes the provider enforce the output schema's format, which leaves no room to think",
            }),
            temperature: field("temperature", "number", "Temperature", true, {
                options: { min: 0, max: 2 },
                description: "Empty uses the provider's default; low values answer more predictably",
            }),
            maxTokens: field("maxTokens", "number", "Max. answer tokens", true, { options: { min: 1 } }),
        },
        inputs: {
            prompt: field("prompt", "string", "Prompt", false, {
                ...promptTextWidget,
                description: "What the model is asked; pills put workflow data into it",
            }),
            instructions: field("instructions", "string", "Instructions", true, {
                ...promptTextWidget,
                description: "How the model should behave (system prompt)",
            }),
            context: field("context", "unknown", "Data", true, {
                description: "A record or other data the prompt is about, appended to the prompt as JSON",
            }),
        },
        outputs: {
            result: field("result", "unknown", "Result", false, { description: "The validated answer object (the text without an output schema)" }),
            text: field("text", "string", "Answer text"),
            model: field("model", "string", "Model"),
            usage: field("usage", "unknown", "Token usage"),
        },
        // The designer offers the output schema's fields as pills under `result`.
        outputSchemaFrom: { result: "outputSchema" },
    });

    node.onExecute(async (request) => {
        const providerHid = text(request.config?.provider);
        if (!providerHid) throw new Error(`Node "${NODE_NAME}": a provider is required`);
        const prompt = buildPrompt(request.inputs.prompt, request.inputs.context);
        if (!prompt) throw new Error(`Node "${NODE_NAME}": the prompt is empty`);

        const schema = readOutputSchema(request.config?.outputSchema);
        const profile = await services.loadProvider(providerHid);
        const modelId = text(request.config?.model) || profile.defaultModel;
        const answer = await services.generate({
            model: services.languageModel(profile, modelId),
            prompt,
            instructions: text(request.inputs.instructions) || undefined,
            schema: schema ? toJsonSchema(schema) : undefined,
            temperature: finite(request.config?.temperature),
            maxOutputTokens: finite(request.config?.maxTokens),
            reasoning: reasoningOf(request.config?.thinking),
        });
        return { outputs: { result: answer.result, text: answer.text, model: modelId, usage: answer.usage } };
    });

    return node;
}
