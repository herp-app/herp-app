/**
 * @file The events of a chat turn as a client reads them, and the mapping from the parts of the AI
 * SDK's `fullStream` to them. A tool line carries the task's title and its state, never the input or
 * the result. An error becomes a short text: the message only, and for a refused herp call only its
 * status, because such an error holds the user token and the signature in its config. An error
 * may name its reason (`provider`: no assistant provider is set up), so a client can say it in its
 * own words.
 */

/** How a turn ended. */
export type TurnState = "done" | "stopped" | "error";

/** Why a turn failed, when a client should say it in its own words: `provider` means no assistant provider is set up. */
export type TurnErrorReason = "provider";

/** Where a tool call stands. */
export type ToolState = "running" | "done" | "error";

/** One event without its place in the log. */
export type TurnEventBody =
    | { type: "text"; text: string }
    | { type: "reasoning"; text: string }
    | { type: "tool"; callId: string; title: string; state: ToolState }
    | { type: "error"; message: string; reason?: TurnErrorReason }
    | { type: "done"; state: TurnState };

/** One event of a turn's log. `seq` counts from 0; `done` is always the last one. */
export type TurnEvent = TurnEventBody & { seq: number };

/** The slice of a `fullStream` part the mapping reads (every `TextStreamPart` fits it). */
export interface IStreamPart {
    type: string;
    text?: unknown;
    toolCallId?: unknown;
    toolName?: unknown;
    error?: unknown;
    finishReason?: unknown;
    [key: string]: unknown;
}

/** The longest error text an event carries. */
const MAX_ERROR_LENGTH = 300;

/** The HTTP status of a refused herp call (an axios error), or nothing for another error. */
export function statusOf(error: unknown): number | undefined {
    const status = (error as { response?: { status?: unknown } } | null | undefined)?.response?.status;
    return typeof status === "number" ? status : undefined;
}

/** An error as a short text for a user. Nothing of the error object but its message or its status. */
export function errorText(error: unknown): string {
    const status = statusOf(error);
    if (status !== undefined) return `herp answered HTTP ${status}.`;
    const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    if (!text.trim()) return "Unknown error";
    return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH - 1)}…` : text;
}

function toolEvent(part: IStreamPart, titleOf: (toolName: string) => string, state: ToolState): TurnEventBody | undefined {
    if (typeof part.toolCallId !== "string" || typeof part.toolName !== "string") return undefined;
    return { type: "tool", callId: part.toolCallId, title: titleOf(part.toolName), state };
}

/** The event a stream part stands for, or nothing for a part a client does not need. */
export function turnEventOf(part: IStreamPart, titleOf: (toolName: string) => string): TurnEventBody | undefined {
    switch (part.type) {
        case "text-delta":
            return typeof part.text === "string" && part.text !== "" ? { type: "text", text: part.text } : undefined;
        case "reasoning-delta":
            return typeof part.text === "string" && part.text !== "" ? { type: "reasoning", text: part.text } : undefined;
        case "tool-call":
            return toolEvent(part, titleOf, "running");
        case "tool-result":
            return toolEvent(part, titleOf, "done");
        case "tool-error":
            return toolEvent(part, titleOf, "error");
        case "error":
            return { type: "error", message: errorText(part.error) };
        default:
            return undefined;
    }
}
