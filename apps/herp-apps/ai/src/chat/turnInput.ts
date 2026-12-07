import type { ModelMessage } from "ai";

/**
 * @file What a turn starts with: the question and the earlier messages of the conversation. The
 * browser holds the conversation and sends the earlier questions and answer texts with each
 * question; tool results are never sent back, so the model calls a tool again when it needs it. The
 * body is checked strictly: roles are only user and assistant, texts are strings, and the question
 * has text of at most 32 000 characters. An earlier message over 32 000 characters is shortened, not
 * refused: the app's own answers can be that long, and a follow-up must still work. It keeps its
 * first 2 000 characters and its end, with a "[…]" line where the cut is. The question and the
 * (shortened) earlier messages have at most 64 000 characters together. Above that the answer is 413,
 * and the browser drops its oldest messages. The model gets the earlier messages as plain user and
 * assistant messages, then the question.
 */

/** The longest question; an earlier message that is longer is shortened to this. */
export const MAX_TEXT_LENGTH = 32_000;
/** The most characters of the question and the earlier messages together. */
export const MAX_TURN_CHARACTERS = 64_000;

/** The line that marks where a shortened message was cut. */
export const CUT_MARK = "\n\n[…]\n\n";
/** How much of its start a shortened message keeps; the rest of the room goes to its end. */
const KEPT_START = 2_000;

/** True when the code unit at `index` is the second half of a character written with two. */
const isLowSurrogate = (text: string, index: number) => /[\uDC00-\uDFFF]/.test(text.charAt(index));

/**
 * The text, or its start and end with the cut mark between when it is longer than `max`. No
 * character written with two code units is cut in two, so the result may be one or two shorter.
 */
export function shortened(text: string, max: number = MAX_TEXT_LENGTH): string {
    if (text.length <= max) return text;
    let startEnd = Math.min(KEPT_START, Math.floor(max / 4));
    if (isLowSurrogate(text, startEnd)) startEnd -= 1;
    let endStart = text.length - (max - startEnd - CUT_MARK.length);
    if (isLowSurrogate(text, endStart)) endStart += 1;
    return `${text.slice(0, startEnd)}${CUT_MARK}${text.slice(endStart)}`;
}

/** One earlier message as the browser sends it. */
export interface IHistoryMessage {
    role: "user" | "assistant";
    text: string;
}

export interface ITurnInput {
    question: string;
    /** The earlier messages, oldest first. */
    history: IHistoryMessage[];
}

/** The checked input, or why it was refused. */
export type TurnInputCheck =
    | { input: ITurnInput }
    | { status: 400 | 413; message: string; reason?: "size" };

const ROLES: ReadonlyArray<string> = ["user", "assistant"];

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

const badRequest = (message: string): TurnInputCheck => ({ status: 400, message });

/** One earlier message, shortened to the limit, or nothing when it is no message. Only role and text are kept. */
function historyMessage(value: unknown): IHistoryMessage | undefined {
    if (!isObject(value)) return undefined;
    const { role, text } = value;
    if (typeof role !== "string" || !ROLES.includes(role) || typeof text !== "string") return undefined;
    return { role: role as IHistoryMessage["role"], text: shortened(text) };
}

/** Checks the body of `POST /api/turns`. */
export function readTurnInput(body: unknown): TurnInputCheck {
    if (!isObject(body)) return badRequest("The body is an object with a question.");
    const { question, history = [] } = body;
    if (typeof question !== "string" || question.trim() === "") return badRequest("A question needs a text.");
    if (question.length > MAX_TEXT_LENGTH) return badRequest(`A question has at most ${MAX_TEXT_LENGTH} characters.`);
    if (!Array.isArray(history)) return badRequest("history is a list of earlier messages.");

    const messages: IHistoryMessage[] = [];
    let characters = question.length;
    for (const item of history) {
        const message = historyMessage(item);
        if (!message) return badRequest('An earlier message has the role "user" or "assistant" and a text.');
        characters += message.text.length;
        messages.push(message);
    }
    if (characters > MAX_TURN_CHARACTERS) {
        return {
            status: 413,
            reason: "size",
            message: `The question and the earlier messages have at most ${MAX_TURN_CHARACTERS} characters together. Leave out the oldest messages.`,
        };
    }
    return { input: { question, history: messages } };
}

/**
 * The messages the model gets: the earlier ones without empty texts, messages of one role that
 * follow each other as one, then the question. The first message is always from the user, because
 * providers refuse a conversation that starts with an answer.
 */
export function modelMessages({ question, history }: ITurnInput): ModelMessage[] {
    const spoken: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (const { role, text } of [...history, { role: "user" as const, text: question }]) {
        if (text.trim() === "") continue;
        const last = spoken.at(-1);
        if (last?.role === role) last.content = `${last.content}\n\n${text}`;
        else if (last || role === "user") spoken.push({ role, content: text });
    }
    return spoken;
}
