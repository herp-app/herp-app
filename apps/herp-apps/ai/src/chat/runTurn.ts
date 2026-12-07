import { streamText } from "ai";
import type { LanguageModel, ModelMessage, ToolSet } from "ai";
import type { IMcpToolset } from "../mcp/mcpClient.js";
import { NoAssistantProvider } from "../providers/assistantProvider.js";
import type { IProviderProfile } from "../providers/providerProfile.js";
import { isLastTurnToolCall, toolLoop } from "../structured/generateStructured.js";
import { systemPrompt } from "./systemPrompt.js";
import type { IStreamPart, TurnErrorReason, TurnState } from "./turnEvents.js";
import { errorText, turnEventOf } from "./turnEvents.js";
import { modelMessages } from "./turnInput.js";
import type { ITurn, ITurnStore } from "./turnStore.js";

/**
 * @file One chat turn, from the question to the answer's last event. It runs detached from any
 * request: the routes start it and the client reads its events from the turn store. The turn asks
 * the assistant's provider with the instructions, the earlier messages the browser sent and the
 * question, gives the model the user's tools, and turns the stream into events. Nothing is read or
 * written as a record: the browser keeps the conversation.
 *
 * A turn ends early when the user stops it, when no request brought a fresh user token and the held
 * one has under 20 seconds left (it ends as `stopped`), when the model or a herp call fails, when
 * the time budget or the step limit is used up, or when its events pass the limit of the store. The
 * last allowed model turn offers no tool, so the model answers in text there. A stop, a lost token and
 * the budget also abort a tool call in flight, down to its HTTP call. This
 * holds while the turn sets up too: reading the provider, connecting the tools and reading the
 * user's label wait only until a stop, a lost token or the budget, because a herp call that never
 * answers would otherwise hold one of the user's three running places until the app restarts. Tools
 * that connect after that are closed. The
 * reason of a failed turn is written to the app log as well as into the events. `runTurn` never
 * rejects, and it logs the text of an error only: a refused herp call holds the user token in its
 * error object.
 *
 * A model writes text before and after its tool calls. Each new block of text starts a paragraph.
 * When no assistant provider is set up, the error event says so with the reason `provider`.
 */

/** What the model stream is asked with. */
export interface IStreamRequest {
    model: LanguageModel;
    instructions: string;
    messages: ModelMessage[];
    /** The user's tools; empty for one plain model call. */
    tools: ToolSet;
    /** Model turns with tools, the final answer included. */
    maxSteps: number;
    abortSignal: AbortSignal;
}

/**
 * What a turn needs besides the store (mockable in specs). The setup calls get a signal that fires
 * when the turn is stopped, runs out of time or loses the user's token; they pass it on where the
 * call can take one. The turn does not wait for a call that ignores it.
 */
export interface ITurnServices {
    /** The assistant's provider, read with the app's own connector. */
    provider(signal: AbortSignal): Promise<IProviderProfile>;
    languageModel(profile: IProviderProfile, modelId?: string): LanguageModel;
    /** The user's tools, on a connection the turn closes. */
    connectTools(signal: AbortSignal): Promise<IMcpToolset>;
    stream(request: IStreamRequest): AsyncIterable<IStreamPart>;
    /** The user's label for the instructions; nothing when it cannot be read. */
    userLabel(signal: AbortSignal): Promise<string | undefined>;
    now(): Date;
}

export interface ITurnLimits {
    /** The longest a turn may run. */
    budgetMs: number;
    /** Under this much life of the newest token the turn stops. */
    minTokenMs: number;
    /** How often the token is checked. */
    tickMs: number;
    maxSteps: number;
}

export const DEFAULT_TURN_LIMITS: ITurnLimits = {
    budgetMs: 300_000,
    minTokenMs: 20_000,
    tickMs: 1_000,
    maxSteps: 10,
};

/** Why a turn failed that still used tools at its step limit. */
function stillUsingTools(maxSteps: number): string {
    return `The assistant did not finish within ${maxSteps} steps: it was still using tools.`;
}

/**
 * The model stream of a turn: the AI SDK's `streamText` with the tool loop settings of the AI Prompt
 * node, so the last allowed turn offers no tool. A tool call there anyway runs nothing; its error
 * part says that the step limit was reached.
 */
export async function* streamChat({ model, instructions, messages, tools, maxSteps, abortSignal }: IStreamRequest): AsyncIterable<IStreamPart> {
    const { fullStream } = streamText({
        model,
        instructions,
        messages,
        abortSignal,
        // The stream carries every error as a part; the default handler would log the raw error.
        onError: () => {},
        ...toolLoop({ tools, maxSteps }),
    });
    for await (const part of fullStream) {
        yield part.type === "error" && isLastTurnToolCall(part.error) ? { type: "error", error: new Error(stillUsingTools(maxSteps)) } : part;
    }
}

/** What parts two blocks of the answer's text. */
const PARAGRAPH = "\n\n";

/**
 * The value of `work`, or a rejection as soon as `signal` fires, whichever comes first. A herp call
 * without a timeout may never answer; the turn must still end. A value that comes after the signal
 * goes to `discard`, so a connection that opens late is closed.
 */
export function untilAborted<T>(work: Promise<T>, signal: AbortSignal, discard: (value: T) => void = () => {}): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        let settled = false;
        const onAbort = () => {
            if (settled) return;
            settled = true;
            reject(signal.reason);
            work.then(discard, () => {});
        };
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort, { once: true });
        work.then(
            (value) => {
                signal.removeEventListener("abort", onAbort);
                if (settled) return;
                settled = true;
                resolve(value);
            },
            (error: unknown) => {
                signal.removeEventListener("abort", onAbort);
                if (settled) return;
                settled = true;
                reject(error);
            },
        );
    });
}

/** Runs the turn to its end and closes its event log with `done`. Never rejects. */
export async function runTurn(turn: ITurn, store: ITurnStore, services: ITurnServices, limits: ITurnLimits = DEFAULT_TURN_LIMITS): Promise<void> {
    /** The answer's text so far, to know where a paragraph starts. */
    let answerText = "";
    let failure: string | undefined;
    /** Ends the turn as failed; the first reason is the one a user reads. Only text is logged, never an error object. */
    const fail = (message: string, logged: string = message, reason?: TurnErrorReason) => {
        console.error(`chat turn ${turn.id} failed:`, logged);
        if (failure !== undefined) return;
        failure = message;
        store.append(turn, { type: "error", message, ...(reason ? { reason } : {}) });
    };

    const tokenGone = new AbortController();
    const budget = new AbortController();
    const ended = new AbortController();
    const interrupted = () => turn.signal.aborted || tokenGone.signal.aborted || budget.signal.aborted;
    const budgetTimer = setTimeout(() => budget.abort(), limits.budgetMs);
    // The client's reads bring fresh tokens. Without them the tools can no longer act as the user.
    const tokenWatch = setInterval(() => {
        if (turn.tokens.remainingMs() < limits.minTokenMs) tokenGone.abort();
    }, limits.tickMs);

    /** Fires on a stop, a token that ran out and the end of the budget: the setup calls end with it. */
    const setupSignal = AbortSignal.any([turn.signal, tokenGone.signal, budget.signal]);
    const closeLate = (toolset: IMcpToolset) => { void toolset.close().catch(() => {}); };

    /** Asks the model and hands its answer out as events. */
    const answer = async () => {
        const profile = await untilAborted(services.provider(setupSignal), setupSignal);
        const model = services.languageModel(profile);
        const toolset = await untilAborted(services.connectTools(setupSignal), setupSignal, closeLate);
        try {
            const titleOf = (toolName: string) => toolset.titles.get(toolName) ?? toolName;
            const userLabel = await untilAborted(services.userLabel(setupSignal).catch(() => undefined), setupSignal);
            const instructions = systemPrompt({ now: services.now(), userLabel, tools: Object.keys(toolset.tools).length > 0 });
            const messages = modelMessages({ question: turn.question, history: [...turn.history] });
            const abortSignal = AbortSignal.any([turn.signal, tokenGone.signal, budget.signal, ended.signal]);

            let finishReason: unknown;
            /** True when a new block of text began after earlier text; the next text then starts a paragraph. */
            let newBlock = false;
            for await (const part of services.stream({ model, instructions, messages, tools: toolset.tools, maxSteps: limits.maxSteps, abortSignal })) {
                if (interrupted()) break;
                if (part.type === "finish") finishReason = part.finishReason;
                // The model writes text before and after its tool calls; without a break the parts run together.
                if (part.type === "text-start" || part.type === "start-step") newBlock = answerText !== "";
                const event = turnEventOf(part, titleOf);
                if (!event) continue;
                if (event.type === "error") {
                    fail(event.message);
                    break;
                }
                if (event.type === "text" && newBlock) {
                    newBlock = false;
                    if (!answerText.endsWith(PARAGRAPH) && store.append(turn, { type: "text", text: PARAGRAPH })) answerText += PARAGRAPH;
                }
                if (!store.append(turn, event)) {
                    fail("The answer is too long and was cut off.");
                    break;
                }
                if (event.type === "text") answerText += event.text;
            }
            // The step limit ended the loop while the model still wanted tools: there is no answer.
            if (!interrupted() && failure === undefined && finishReason === "tool-calls") {
                fail(stillUsingTools(limits.maxSteps));
            }
        } finally {
            ended.abort();
            await toolset.close().catch(() => {});
        }
    };

    let state: TurnState = "done";
    try {
        try {
            await answer();
        } catch (error) {
            // A stream that ends by its signal may throw; that is a stop, not a failure.
            if (!interrupted()) fail(errorText(error), errorText(error), error instanceof NoAssistantProvider ? "provider" : undefined);
        }
        const stopped = turn.signal.aborted || tokenGone.signal.aborted;
        if (failure === undefined && !stopped && budget.signal.aborted) fail(`No final answer within ${limits.budgetMs / 1000} seconds.`);
        state = failure !== undefined ? "error" : stopped ? "stopped" : "done";
    } catch (error) {
        fail("The turn failed.", errorText(error));
        state = "error";
    } finally {
        clearTimeout(budgetTimer);
        clearInterval(tokenWatch);
        store.append(turn, { type: "done", state: failure !== undefined ? "error" : state });
    }
}
