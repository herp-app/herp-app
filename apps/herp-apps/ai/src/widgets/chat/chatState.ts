import type { Atom, PrimitiveAtom, WritableAtom } from "jotai";
import { atom } from "jotai";
import type { ToolState, TurnEvent, TurnState } from "../../chat/turnEvents.js";

/**
 * @file The state of one chat of the palette panel: the text in the composer and the turns,
 * which are the questions sent from this chat with what the assistant answered. Nothing is stored
 * on the server, so these turns are the whole conversation. A reducer turns the user's actions and
 * a turn's events into that state; events are applied by their offset, so a batch read twice
 * changes nothing. A turn that is gone without a trace gives its text back to the composer; one the
 * app says has ended stays as it ended. The state lives in jotai atoms made per chat, split so the
 * composer and the message list each follow only their part. For the palette panel a turn also
 * keeps why it failed (`reason`: the app's reason of a refused start, `provider` when no assistant
 * provider is set up, `lost` for a lost connection) and how many earlier messages its question left
 * out to stay within the size limit (`dropped`); `clear` starts over. Every question that goes out
 * empties the composer. A palette question that must wait for the running answer is kept as
 * `queued` (`queue`).
 */

/** Where a local turn stands. `stopping`: the user asked to stop and the turn has not ended yet. */
export type LocalTurnStatus = "starting" | "running" | "stopping" | "done" | "stopped" | "error";

/** One tool call of a local turn. */
export interface IToolLine {
    callId: string;
    title: string;
    state: ToolState;
}

/** A question sent from this chat, with what the assistant answered so far. */
export interface ILocalTurn {
    /** The chat's own name for the turn; it exists before the app names the turn. */
    key: string;
    /** The app's id of the turn, once it started. */
    turnId?: string;
    /** What the user wrote. */
    text: string;
    answer: string;
    /** The model's thinking; shown while the turn runs and never sent back. */
    reasoning: string;
    tools: IToolLine[];
    status: LocalTurnStatus;
    error?: string;
    /**
     * Why the turn failed, when that is known: `limit` (three answers run), `size` (too many
     * characters), `provider` (no assistant provider is set up) or `lost` (no connection).
     */
    reason?: string;
    /** How many earlier messages the question left out, so the question and the rest fit the limit. */
    dropped?: number;
    /** True when the connection was lost and the turn may still run in the app. */
    lost?: boolean;
    /** The number of events already applied. */
    next: number;
}

export interface IChatState {
    turns: ILocalTurn[];
    /** The text in the composer. */
    draft: string;
    /** A question from the palette that goes out when the running answer ended. */
    queued?: string;
}

export type ChatAction =
    | { type: "draft"; text: string }
    | { type: "send"; key: string; text: string; dropped?: number }
    | { type: "started"; key: string; turnId: string }
    | { type: "resumed"; turnId: string; text: string }
    | { type: "events"; turnId: string; events: TurnEvent[]; next: number }
    | { type: "stopping"; turnId: string }
    | { type: "failed"; key: string; message: string; reason?: string; lost?: boolean }
    | { type: "dismiss"; key: string }
    | { type: "rejected"; key: string }
    | { type: "gone"; turnId: string }
    | { type: "ended"; turnId: string; state: TurnState }
    | { type: "clear" }
    | { type: "queue"; text: string | undefined };

export const EMPTY_CHAT: IChatState = { turns: [], draft: "" };

const isActive = (turn: ILocalTurn): boolean => turn.status === "starting" || turn.status === "running" || turn.status === "stopping";

/** Whether an answer is on its way, so nothing new can be sent. */
export function isBusy(state: IChatState): boolean {
    return state.turns.some(isActive);
}

/** The state with one turn replaced; the same state when no turn matches or nothing changed. */
function withTurn(state: IChatState, matches: (turn: ILocalTurn) => boolean, change: (turn: ILocalTurn) => ILocalTurn): IChatState {
    const index = state.turns.findIndex(matches);
    if (index < 0) return state;
    const changed = change(state.turns[index]);
    if (changed === state.turns[index]) return state;
    return { ...state, turns: state.turns.map((turn, at) => (at === index ? changed : turn)) };
}

function applyEvent(turn: ILocalTurn, event: TurnEvent): ILocalTurn {
    switch (event.type) {
        case "text":
            return { ...turn, answer: turn.answer + event.text };
        case "reasoning":
            return { ...turn, reasoning: turn.reasoning + event.text };
        case "tool": {
            const line: IToolLine = { callId: event.callId, title: event.title, state: event.state };
            const known = turn.tools.some((tool) => tool.callId === event.callId);
            return { ...turn, tools: known ? turn.tools.map((tool) => (tool.callId === event.callId ? line : tool)) : [...turn.tools, line] };
        }
        case "error":
            return { ...turn, error: event.message, ...(event.reason ? { reason: event.reason } : {}) };
        case "done":
            return { ...turn, status: event.state };
        default:
            return turn;
    }
}

/** The state without a turn, with the turn's text back in an empty composer. */
function textBack(state: IChatState, turn: ILocalTurn): IChatState {
    return {
        ...state,
        turns: state.turns.filter((other) => other !== turn),
        draft: state.draft.trim() === "" ? turn.text : state.draft,
    };
}

export function reduceChat(state: IChatState, action: ChatAction): IChatState {
    switch (action.type) {
        case "draft":
            return action.text === state.draft ? state : { ...state, draft: action.text };

        case "send":
            if (action.text.trim() === "" || isBusy(state)) return state;
            return {
                ...state,
                draft: "",
                turns: [...state.turns, {
                    key: action.key,
                    text: action.text,
                    answer: "",
                    reasoning: "",
                    tools: [],
                    status: "starting",
                    next: 0,
                    ...(action.dropped ? { dropped: action.dropped } : {}),
                }],
            };

        case "started":
            return withTurn(state, (turn) => turn.key === action.key, (turn) => ({ ...turn, turnId: action.turnId, status: "running" }));

        case "resumed": {
            const known = state.turns.find((turn) => turn.turnId === action.turnId);
            if (!known) {
                const turn: ILocalTurn = { key: action.turnId, turnId: action.turnId, text: action.text, answer: "", reasoning: "", tools: [], status: "running", next: 0 };
                return { ...state, turns: [...state.turns, turn] };
            }
            if (!known.lost) return state;
            return withTurn(state, (turn) => turn === known, ({ lost: _lost, error: _error, reason: _reason, ...turn }) => ({ ...turn, status: "running" }));
        }

        case "events":
            return withTurn(state, (turn) => turn.turnId === action.turnId, (turn) => {
                const fresh = action.events.filter((event) => event.seq >= turn.next);
                if (fresh.length === 0) return turn;
                const applied = fresh.reduce(applyEvent, turn);
                return { ...applied, next: Math.max(turn.next, action.next, fresh[fresh.length - 1].seq + 1) };
            });

        case "stopping":
            return withTurn(state, (turn) => turn.turnId === action.turnId, (turn) => (turn.status === "running" ? { ...turn, status: "stopping" } : turn));

        case "failed":
            return withTurn(state, (turn) => turn.key === action.key, (turn) => (
                { ...turn, status: "error", error: action.message, ...(action.reason ? { reason: action.reason } : {}), ...(action.lost ? { lost: true } : {}) }
            ));

        case "dismiss": {
            const turns = state.turns.filter((turn) => turn.key !== action.key);
            return turns.length === state.turns.length ? state : { ...state, turns };
        }

        case "rejected": {
            const turn = state.turns.find((other) => other.key === action.key);
            return turn ? textBack(state, turn) : state;
        }

        case "gone": {
            // Nothing tells how the turn ended: the question goes back, so the user can ask it again.
            const turn = state.turns.find((other) => other.turnId === action.turnId);
            return turn ? textBack(state, turn) : state;
        }

        case "ended": {
            // The app knows how the turn ended: it stays with what was read of it.
            const turn = state.turns.find((other) => other.turnId === action.turnId);
            if (!turn) return state;
            return withTurn(state, (other) => other === turn, ({ lost: _lost, error: _error, reason: _reason, ...rest }) => ({ ...rest, status: action.state }));
        }

        case "clear":
            return EMPTY_CHAT;

        case "queue": {
            if (action.text === state.queued) return state;
            const { queued: _queued, ...rest } = state;
            return action.text === undefined ? rest : { ...rest, queued: action.text };
        }

        default:
            return state;
    }
}

/** The turns the app still runs, each with the offset to read on from: what must be read on when the chat leaves the screen. */
export function runningTurns(state: IChatState): Array<{ turnId: string; next: number }> {
    const running: Array<{ turnId: string; next: number }> = [];
    for (const turn of state.turns) {
        if (turn.turnId !== undefined && isActive(turn)) running.push({ turnId: turn.turnId, next: turn.next });
    }
    return running;
}

/** The reason of a failed turn among its events, for the system log. */
export function errorOf(events: TurnEvent[]): string | undefined {
    for (const event of events) {
        if (event.type === "error") return event.message;
    }
    return undefined;
}

/** The atoms of one chat. */
export interface IChatAtoms {
    state: PrimitiveAtom<IChatState>;
    dispatch: WritableAtom<null, [ChatAction], void>;
    turns: Atom<ILocalTurn[]>;
    draft: Atom<string>;
    queued: Atom<string | undefined>;
    busy: Atom<boolean>;
}

/** Makes the atoms for one chat, from an empty chat or the given state; the chat hands them to its parts through a context. */
export function createChatAtoms(initial: IChatState = EMPTY_CHAT): IChatAtoms {
    const state = atom<IChatState>(initial);
    return {
        state,
        dispatch: atom(null, (get, set, action: ChatAction) => { set(state, reduceChat(get(state), action)); }),
        turns: atom((get) => get(state).turns),
        draft: atom((get) => get(state).draft),
        queued: atom((get) => get(state).queued),
        busy: atom((get) => isBusy(get(state))),
    };
}
