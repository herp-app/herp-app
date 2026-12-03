import { randomUUID } from "node:crypto";
import type { TurnEvent, TurnEventBody, TurnState } from "./turnEvents.js";
import type { IHistoryMessage } from "./turnInput.js";
import type { ITokenHolder } from "./userToken.js";
import { createTokenHolder } from "./userToken.js";

/**
 * @file The running chat turns of the app, in memory. `createTurnStore()` is called once in index.ts
 * and handed to the routes and the turn engine, so no module holds state. A turn belongs to the user
 * who started it: every lookup names the caller, and another caller gets nothing. A turn holds the
 * question and the earlier messages the browser sent; nothing of it is stored anywhere else. Each
 * turn has an event log a client reads from an offset, with readers that wait for the next event.
 * Limits: three running turns per user, 2 MiB of events per turn, four readers per turn at once; a
 * turn is dropped 60 seconds after its end. Of a dropped turn the store keeps for an hour how it
 * ended, so a client that comes back late can tell a finished turn from a lost one. A restart of
 * the app loses the running turns.
 */

export const MAX_RUNNING_PER_USER = 3;
export const MAX_EVENT_BYTES = 2 * 1024 * 1024;
export const DROP_AFTER_MS = 60_000;
/** How long a read waits for more events once the first one is there. */
export const BATCH_MS = 150;
/** The polls and streams one turn serves at once. A chat needs one; a second window and a retry fit too. */
export const MAX_READERS_PER_TURN = 4;
/** How long the store knows how a dropped turn ended. */
export const ENDED_KEPT_MS = 60 * 60 * 1000;
/** The dropped turns the store knows of at most; the oldest go first. */
export const MAX_ENDED_TURNS = 5_000;

/** A turn id as the store makes it: a lowercase UUID. */
export const TURN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface ITurn {
    readonly id: string;
    /** The hid of the user who started the turn. */
    readonly caller: string;
    /** The tenant of the request that started the turn; undefined is the default tenant. */
    readonly tenant: string | undefined;
    /** What the user asks. */
    readonly question: string;
    /** The earlier messages the browser sent, oldest first. */
    readonly history: ReadonlyArray<IHistoryMessage>;
    /** The newest user token the caller's requests brought. */
    readonly tokens: ITokenHolder;
    /** Fires when the caller stops the turn. */
    readonly signal: AbortSignal;
}

export interface ITurnStart {
    caller: string;
    tenant: string | undefined;
    question: string;
    history: ReadonlyArray<IHistoryMessage>;
}

export interface ITurnRead {
    events: TurnEvent[];
    /** The offset of the next read. */
    next: number;
    /** The turn ended and `events` holds its last event, or it was read before. */
    done: boolean;
}

/** What the store still knows of a turn it dropped. */
export interface IEndedTurn {
    state: TurnState;
}

export interface ITurnStore {
    /** Starts a turn, or refuses with `limit` when the user runs three already. */
    start(input: ITurnStart): ITurn | { refused: "limit" };
    /** The turn, for the caller who started it. */
    get(turnId: string, caller: string): ITurn | undefined;
    /** Adds an event. False when the turn is over or the event passes the byte limit; `error` and `done` always fit, and `done` ends the turn. */
    append(turn: ITurn, event: TurnEventBody): boolean;
    /** The events from offset `after`. Waits up to `waitMs` for the first one, then shortly for more. */
    read(turn: ITurn, after: number, waitMs: number): Promise<ITurnRead>;
    stop(turn: ITurn): void;
    isDone(turn: ITurn): boolean;
    /** Counts one more reader of the turn and gives the function that counts it out again; nothing when the turn has four. */
    enter(turn: ITurn): (() => void) | undefined;
    /** How a dropped turn ended, for the caller who started it, up to an hour after its end. */
    ended(turnId: string, caller: string): IEndedTurn | undefined;
}

export interface ITurnStoreOptions {
    now?: () => number;
    batchMs?: number;
    maxBytes?: number;
    maxEnded?: number;
}

interface ITurnState {
    turn: ITurn;
    abort: AbortController;
    events: TurnEvent[];
    bytes: number;
    endedAt?: number;
    /** How the turn ended, from its `done` event. */
    endState?: TurnState;
    readers: number;
    waiters: Set<() => void>;
}

interface IEndedState extends IEndedTurn {
    caller: string;
    endedAt: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createTurnStore(options: ITurnStoreOptions = {}): ITurnStore {
    const now = options.now ?? Date.now;
    const batchMs = options.batchMs ?? BATCH_MS;
    const maxBytes = options.maxBytes ?? MAX_EVENT_BYTES;
    const maxEnded = options.maxEnded ?? MAX_ENDED_TURNS;
    const turns = new Map<string, ITurnState>();
    /** The dropped turns, oldest first. */
    const endedTurns = new Map<string, IEndedState>();

    const sweep = () => {
        for (const [id, state] of turns) {
            if (state.endedAt === undefined || now() - state.endedAt < DROP_AFTER_MS) continue;
            turns.delete(id);
            endedTurns.set(id, { caller: state.turn.caller, state: state.endState ?? "error", endedAt: state.endedAt });
        }
        for (const [id, ended] of endedTurns) {
            if (now() - ended.endedAt >= ENDED_KEPT_MS || endedTurns.size > maxEnded) endedTurns.delete(id);
        }
    };
    const stateOf = (turn: ITurn) => {
        const state = turns.get(turn.id);
        return state?.turn === turn ? state : undefined;
    };
    const runningStates = () => [...turns.values()].filter((state) => state.endedAt === undefined);

    /** Resolves on the next event of the turn or after `ms`, whichever comes first. */
    const nextEvent = (state: ITurnState, ms: number) => new Promise<void>((resolve) => {
        const wake = () => {
            clearTimeout(timer);
            state.waiters.delete(wake);
            resolve();
        };
        const timer = setTimeout(wake, ms);
        state.waiters.add(wake);
    });

    return {
        start: (input) => {
            sweep();
            if (runningStates().filter(({ turn }) => turn.caller === input.caller).length >= MAX_RUNNING_PER_USER) return { refused: "limit" };
            const abort = new AbortController();
            const turn: ITurn = {
                id: randomUUID(),
                caller: input.caller,
                tenant: input.tenant,
                question: input.question,
                history: [...input.history],
                tokens: createTokenHolder(input.caller, now),
                signal: abort.signal,
            };
            turns.set(turn.id, { turn, abort, events: [], bytes: 0, readers: 0, waiters: new Set() });
            return turn;
        },

        get: (turnId, caller) => {
            sweep();
            const state = turns.get(turnId);
            return state && state.turn.caller === caller ? state.turn : undefined;
        },

        append: (turn, body) => {
            const state = stateOf(turn);
            if (!state || state.endedAt !== undefined) return false;
            const event: TurnEvent = { ...body, seq: state.events.length };
            const bytes = Buffer.byteLength(JSON.stringify(event));
            const closing = body.type === "error" || body.type === "done";
            if (!closing && state.bytes + bytes > maxBytes) return false;
            state.events.push(event);
            state.bytes += bytes;
            if (body.type === "done") {
                state.endedAt = now();
                state.endState = body.state;
                // Without a request nothing sweeps: the timer frees the events of a turn nobody reads.
                setTimeout(sweep, DROP_AFTER_MS + 1_000).unref();
            }
            for (const wake of [...state.waiters]) wake();
            return true;
        },

        read: async (turn, after, waitMs) => {
            const state = stateOf(turn);
            if (!state) return { events: [], next: 0, done: true };
            const from = Math.min(Math.max(0, after), state.events.length);
            if (state.events.length === from && state.endedAt === undefined && waitMs > 0) await nextEvent(state, waitMs);
            // A model writes in small pieces: wait a moment so one answer carries several of them.
            if (state.events.length > from && state.endedAt === undefined && batchMs > 0) await sleep(batchMs);
            const events = state.events.slice(from);
            return { events, next: from + events.length, done: state.endedAt !== undefined };
        },

        stop: (turn) => stateOf(turn)?.abort.abort(),

        isDone: (turn) => stateOf(turn)?.endedAt !== undefined,

        enter: (turn) => {
            const state = stateOf(turn);
            if (!state || state.readers >= MAX_READERS_PER_TURN) return undefined;
            state.readers += 1;
            let inside = true;
            return () => {
                if (!inside) return;
                inside = false;
                state.readers -= 1;
            };
        },

        ended: (turnId, caller) => {
            sweep();
            const ended = endedTurns.get(turnId);
            return ended && ended.caller === caller ? { state: ended.state } : undefined;
        },
    };
}
