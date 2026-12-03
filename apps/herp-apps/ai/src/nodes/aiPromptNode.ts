import type { IAppNodeConfiguration, IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { LanguageModel } from "ai";
import type { IMcpToolset } from "../mcp/mcpClient.js";
import type { IProviderProfile } from "../providers/providerProfile.js";
import type { IGenerateRequest, IGenerateResult, IUsage, Reasoning } from "../structured/generateStructured.js";
import { DEFAULT_MAX_STEPS } from "../structured/generateStructured.js";
import { readOutputSchema, toJsonSchema } from "../structured/outputSchema.js";

/**
 * @file The workflow node "AI Prompt": sends a prompt built in the workflow (inputs with pills) to
 * the provider the node names and hands the validated answer to downstream nodes. Field contracts,
 * input normalization and the execute handler; provider lookup, model, tools and the validated call
 * come in through the host so specs run without herp or a model. The provider is always read with the
 * app's own key. The AI tasks the node selects run as the job's user, whose token goes only to the
 * tool connection, and a selection of which no tool can be used fails the node before any model call.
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

const NODE_TIMEOUT_MS = 300_000;
/** The handler's own end: its reason has to reach the engine before the engine gives up on the node. */
export const NODE_BUDGET_MS = NODE_TIMEOUT_MS - 5_000;

/** One step could never answer after a tool call. */
const MIN_STEPS = 2;
const MAX_STEPS = 20;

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
    /** The `aiTask` records of the MCP Server app the model may call; empty → no tools. */
    tools?: unknown;
    /** Model turns with tools, the final answer included; empty → DEFAULT_MAX_STEPS. */
    maxSteps?: number;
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
    /** The tools of these tasks the token's user may use, on a connection the caller closes; `signal` ends the connect. */
    connectTools(userToken: string, taskHids: string[], signal?: AbortSignal): Promise<IMcpToolset>;
    /** Fires shortly before the engine gives up on the node. */
    budgetSignal(): AbortSignal;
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

/** Task hids out of the node's rows: a new row starts as "" and is stored (emitInvalidValues). */
function taskHidsOf(value: unknown): string[] {
    const rows = Array.isArray(value) ? value : [value];
    const hids = rows.map((row) => text(row && typeof row === "object" ? (row as { _hid?: unknown })._hid : row));
    return [...new Set(hids.filter((hid) => hid !== ""))];
}

function stepLimit(value: unknown): number {
    const steps = finite(value);
    return steps === undefined ? DEFAULT_MAX_STEPS : Math.min(MAX_STEPS, Math.max(MIN_STEPS, Math.floor(steps)));
}

/** The prompt the model gets: the prompt text, then the context data as JSON when there is any. */
export function buildPrompt(prompt: unknown, context: unknown): string {
    const body = typeof prompt === "string" ? prompt.trim() : prompt === undefined || prompt === null ? "" : JSON.stringify(prompt);
    if (context === undefined || context === null || context === "") return body;
    const data = typeof context === "string" ? context : JSON.stringify(context, null, 2);
    return `${body}\n\nData:\n${data}`;
}

/** The model call with the node's tools, on one MCP connection per call. */
async function generateWithTools(
    services: IAiPromptServices,
    request: IGenerateRequest,
    userToken: string | undefined,
    taskHids: string[],
    maxSteps: number,
): Promise<IGenerateResult> {
    if (!userToken) {
        throw new Error(`Node "${NODE_NAME}": its tools run as the job's user, but herp sent no user token. `
            + "Update the AI app so it may act as the user, and run the job as a person.");
    }
    const toolset = await services.connectTools(userToken, taskHids, request.abortSignal);
    try {
        // A model told to look something up, with no tool to do it, may invent the answer.
        if (Object.keys(toolset.tools).length === 0) {
            throw new Error(`Node "${NODE_NAME}": none of its ${taskHids.length} tools can be used. The job's user may not read their targets, `
                + "or the tasks are disabled, deleted, of a kind without a tool, lists without filter fields, or have a target the MCP Server app cannot name (see its log).");
        }
        return await services.generate({ ...request, tools: toolset.tools, maxSteps });
    } finally {
        await toolset.close();
    }
}

/**
 * Workflow node "aiPrompt".
 *
 * SYNCHRONOUS, with a five-minute budget (local models are slow, and a tool loop is several of their
 * turns): the async protocol cannot report a failed execution, and a model that does not answer, or
 * answers outside the schema, must fail the node with the reason. The handler ends itself before the
 * engine's timeout, which would not stop it from running tools as the user. The end of the budget
 * also aborts the tool connection and a tool call in flight, down to its HTTP call; the last allowed
 * step offers no tool. Nothing is kept between runs — every run reads its provider and builds its
 * model afresh.
 */
export function registerAiPromptNode(host: IAiPromptHost, services: IAiPromptServices): HerpAppNode<IAiPromptInputs, IAiPromptOutputs, IAiPromptConfig> {
    const node = host.node<IAiPromptInputs, IAiPromptOutputs, IAiPromptConfig>({
        name: NODE_NAME,
        label: "AI Prompt",
        description: "Asks an LLM provider and returns its answer, validated against the output schema",
        icon: "smart_toy",
        timeout: NODE_TIMEOUT_MS,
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
            tools: field("tools", "multiple", "Tools", true, {
                description: "AI tasks of the MCP Server app the model may call, as the user the job runs as. "
                    + "Record text can steer these tools, so choose tasks as narrow as the least trusted author of that text",
                items: field("tool", "reference", "Tool", false, { reference: { type: "Content__mcp__aiTask" } }),
            }),
            maxSteps: field("maxSteps", "number", "Max. steps", true, {
                options: { min: MIN_STEPS, max: MAX_STEPS },
                description: `Model turns with tools, the final answer included; empty allows ${DEFAULT_MAX_STEPS}. A model still calling tools then fails the node`,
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
        const budget = services.budgetSignal();
        const providerHid = text(request.config?.provider);
        if (!providerHid) throw new Error(`Node "${NODE_NAME}": a provider is required`);
        const prompt = buildPrompt(request.inputs.prompt, request.inputs.context);
        if (!prompt) throw new Error(`Node "${NODE_NAME}": the prompt is empty`);

        const schema = readOutputSchema(request.config?.outputSchema);
        const profile = await services.loadProvider(providerHid);
        const modelId = text(request.config?.model) || profile.defaultModel;
        const taskHids = taskHidsOf(request.config?.tools);
        const generateRequest: IGenerateRequest = {
            model: services.languageModel(profile, modelId),
            prompt,
            instructions: text(request.inputs.instructions) || undefined,
            schema: schema ? toJsonSchema(schema) : undefined,
            temperature: finite(request.config?.temperature),
            maxOutputTokens: finite(request.config?.maxTokens),
            reasoning: reasoningOf(request.config?.thinking),
            abortSignal: budget,
        };
        try {
            const answer = taskHids.length === 0
                ? await services.generate(generateRequest)
                : await generateWithTools(services, generateRequest, request.userToken, taskHids, stepLimit(request.config?.maxSteps));
            return { outputs: { result: answer.result, text: answer.text, model: modelId, usage: answer.usage } };
        } catch (error) {
            if (budget.aborted) throw new Error(`Node "${NODE_NAME}": no final answer within ${NODE_BUDGET_MS / 1000} seconds.`);
            throw error;
        }
    });

    return node;
}
