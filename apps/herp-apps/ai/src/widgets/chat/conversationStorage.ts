import type { IChatState, ILocalTurn, IToolLine, LocalTurnStatus } from "./chatState.js";
import { EMPTY_CHAT, reduceChat } from "./chatState.js";

/**
 * @file The palette panel's conversation in the browser tab. It is kept in the tab's
 * sessionStorage: a reload keeps it, closing the tab removes it, and nothing goes to the server.
 * The model's thinking is not kept; a palette question that waits for the running answer is. What is read back is checked field by field, so a broken or
 * foreign value gives an empty chat and a turn that is not one is dropped. A question whose start
 * never came back (the tab reloaded while it was sent) goes back into the composer, unless the
 * caller still waits for that start. A blocked storage never breaks the panel: reading gives an
 * empty chat and writing does nothing. While an answer streams, the writes are bundled.
 */

/** The slice of sessionStorage the panel uses. */
export interface IConversationStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

/** The key of the conversation in the tab's storage. */
export const CONVERSATION_KEY = "herp.ai.palette.conversation";

/** The shape of the stored value; another version is not read. */
const VERSION = 1;

const STATUSES: ReadonlyArray<string> = ["starting", "running", "stopping", "done", "stopped", "error"];
const TOOL_STATES: ReadonlyArray<string> = ["running", "done", "error"];

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function toolOf(value: unknown): IToolLine | undefined {
    if (!isObject(value)) return undefined;
    const { callId, title, state } = value;
    if (typeof callId !== "string" || typeof title !== "string" || typeof state !== "string" || !TOOL_STATES.includes(state)) return undefined;
    return { callId, title, state: state as IToolLine["state"] };
}

/** A stored turn, or nothing when it is not one. */
function turnOf(value: unknown): ILocalTurn | undefined {
    if (!isObject(value)) return undefined;
    const { key, turnId, text, answer, tools, status, error, reason, dropped, lost, next } = value;
    if (typeof key !== "string" || typeof text !== "string" || typeof answer !== "string") return undefined;
    if (typeof status !== "string" || !STATUSES.includes(status) || typeof next !== "number" || !Array.isArray(tools)) return undefined;
    return {
        key,
        ...(typeof turnId === "string" ? { turnId } : {}),
        text,
        answer,
        reasoning: "",
        tools: tools.map(toolOf).filter((tool): tool is IToolLine => tool !== undefined),
        status: status as LocalTurnStatus,
        next,
        ...(typeof error === "string" ? { error } : {}),
        ...(typeof reason === "string" ? { reason } : {}),
        ...(typeof dropped === "number" && dropped > 0 ? { dropped } : {}),
        ...(lost === true ? { lost: true } : {}),
    };
}

/**
 * The conversation kept in the tab, or an empty chat. A turn that has no id from the app while it
 * should run gives its question back to the composer, unless its key is in `waiting`: the caller
 * still waits for its start.
 */
export function loadConversation(storage: IConversationStorage | undefined, waiting: ReadonlySet<string> = new Set()): IChatState {
    let stored: unknown;
    try {
        const text = storage?.getItem(CONVERSATION_KEY);
        if (!text) return EMPTY_CHAT;
        stored = JSON.parse(text);
    } catch {
        return EMPTY_CHAT;
    }
    if (!isObject(stored) || stored.version !== VERSION || !Array.isArray(stored.turns)) return EMPTY_CHAT;
    const turns = stored.turns.map(turnOf).filter((turn): turn is ILocalTurn => turn !== undefined);
    let state: IChatState = {
        turns,
        draft: typeof stored.draft === "string" ? stored.draft : "",
        ...(typeof stored.queued === "string" && stored.queued !== "" ? { queued: stored.queued } : {}),
    };
    for (const turn of turns) {
        const unnamed = turn.turnId === undefined && (turn.status === "starting" || turn.status === "running" || turn.status === "stopping");
        if (unnamed && !waiting.has(turn.key)) state = reduceChat(state, { type: "rejected", key: turn.key });
    }
    return state;
}

/** Keeps the conversation in the tab, without the model's thinking. */
export function saveConversation(storage: IConversationStorage | undefined, state: IChatState): void {
    try {
        const turns = state.turns.map(({ reasoning: _reasoning, ...turn }) => turn);
        storage?.setItem(CONVERSATION_KEY, JSON.stringify({ version: VERSION, turns, draft: state.draft, ...(state.queued ? { queued: state.queued } : {}) }));
    } catch {
        // A blocked or full storage: the conversation lives on in the panel until the tab reloads.
    }
}

/** Forgets the conversation of the tab. */
export function clearConversation(storage: IConversationStorage | undefined): void {
    try {
        storage?.removeItem(CONVERSATION_KEY);
    } catch {
        // Nothing was kept.
    }
}

export interface ISaver {
    /** Writes the state after the delay; a newer state before that replaces it. */
    save(state: IChatState): void;
    /** Writes a waiting state at once. */
    flush(): void;
    /** Drops a waiting state. */
    cancel(): void;
}

/** Bundles the writes of a streaming answer: at most one write per delay, always of the newest state. */
export function createSaver(write: (state: IChatState) => void, delayMs: number): ISaver {
    let waiting: IChatState | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
        clearTimeout(timer);
        timer = undefined;
        if (waiting === undefined) return;
        const state = waiting;
        waiting = undefined;
        write(state);
    };
    return {
        save: (state) => {
            waiting = state;
            if (timer === undefined) timer = setTimeout(flush, delayMs);
        },
        flush,
        cancel: () => {
            clearTimeout(timer);
            timer = undefined;
            waiting = undefined;
        },
    };
}
