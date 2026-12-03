import type { createStore } from "jotai";
import type { PalettePanelVia } from "herp-widget";
import { atom } from "jotai";
import { MAX_TEXT_LENGTH } from "../../chat/turnInput.js";
import type { ChatAction, IChatAtoms, IChatState, ILocalTurn } from "./chatState.js";
import { isBusy, reduceChat, runningTurns } from "./chatState.js";
import type { IConversationStorage } from "./conversationStorage.js";
import { clearConversation, createSaver, loadConversation, saveConversation } from "./conversationStorage.js";
import { historyFor } from "./history.js";
import type { IStartRefusal, ITurnClient } from "./turnClient.js";
import type { ITurnKeeper } from "./turnKeeper.js";

/**
 * @file The palette panel's session: what the panel does with the question, its turns and the
 * conversation the browser tab keeps. It knows nothing of React, so a spec drives it.
 *
 * - How the entry was chosen decides what the palette's question does (`ask`): from a normal
 *   search ("search") it starts a new conversation, as "New question" does, then asks; by its
 *   command ("command") it is a follow-up of the conversation the tab keeps; by the row
 *   "Continue" ("resume") it only opens that conversation. Chosen again while the panel is
 *   mounted, the new request goes through `ask` too.
 * - The question typed in the palette starts the first turn at once. As a follow-up it goes out
 *   after the conversation's turns; while an answer of that conversation still
 *   runs, it waits (`queued`, shown in the panel and kept in the tab's storage) and goes out when
 *   that answer ended, also after a remount or a reload: the next panel sends it once nothing runs.
 *   Whenever a question goes out (from the palette, waiting, or typed in the composer), the
 *   composer is empty afterwards; a draft there is dropped. A question that did not go out (too
 *   long, refused start) goes back into the composer. "New question" drops a waiting question, and
 *   so does a question from a normal search, before the waiting one could go out. An
 *   empty question (`/ask` alone, or the row "Continue: …") opens the conversation and sends
 *   nothing. The question is used once per session, however often the panel attaches.
 * - A follow-up sends the earlier questions and answer texts, cut by size only (history.ts).
 * - While the panel is mounted it reads its turns itself, also while the palette is closed, and it
 *   calls `onSettled` when a read turn ended, failed or lost its connection.
 * - The conversation is written to the tab's storage while it changes.
 * - When the panel is unmounted (`detach`), the page's turn keeper reads each running turn on and
 *   writes what it reads into the tab's storage, which also keeps the turn's user token fresh. The
 *   next panel (`attach`) takes the turn back and reads on where the storage stands.
 * - A refused start keeps the app's reason (`limit`, `size`, `invalid` for a 400, or by the status), a
 *   lost connection the reason `lost`. `retry` reads a lost turn again or sends a failed question
 *   again. A question over `MAX_TEXT_LENGTH` is not sent: its turn fails with the reason `length`
 *   and the text goes back into the composer, to be shortened.
 * - A start belongs to the page, not to the panel that sent it (`IPanelPage`). Its question stays in
 *   the stored conversation while it waits, so the next panel keeps it. When it comes back it lands
 *   in the panel shown then, or, with no panel, only its own result goes into the stored
 *   conversation. When its question is gone ("New question" came first), its turn is stopped.
 * - `clear` ("New question") forgets the conversation and stops the running turns this page load
 *   started. A turn the tab's storage brought along (a reload, or a duplicated tab, which copies
 *   sessionStorage) is only no longer read: a duplicated tab never stops the other tab's answer,
 *   and an answer nobody reads ends by itself after about 100 seconds.
 * - An answer the user stopped is no news: `onSettled` is not called for it.
 */

type JotaiStore = ReturnType<typeof createStore>;

/** What a start gives back: the turn's id, or why the app refused it. */
type StartResult = { turnId: string } | IStartRefusal;

/** The mounted panel of the page, which takes a start that came back after its panel left. */
interface IStartTaker {
    /** Applies the start of the question `key`; false when the panel does not hold that question. */
    take(key: string, result: StartResult): boolean;
}

/** What the panels of one page share; one per page load, so it outlives every panel. */
export interface IPanelPage {
    /** The questions whose start has not come back yet. */
    waiting: Set<string>;
    /** The turns started on this page load: only these are stopped by "New question". */
    started: Set<string>;
    /** The panel mounted now, if any. */
    shown: IStartTaker | null;
}

export function createPanelPage(): IPanelPage {
    return { waiting: new Set(), started: new Set(), shown: null };
}

/** The page's shared panel state: the same one in every jotai store, like the turn keeper. */
export const panelPageAtom = atom<IPanelPage>(createPanelPage());

export interface IPanelSessionOptions {
    store: JotaiStore;
    atoms: IChatAtoms;
    client: ITurnClient;
    keeper: ITurnKeeper;
    /** What the panels of the page share. */
    page: IPanelPage;
    /** The tab's sessionStorage; without it nothing outlives the panel. */
    storage?: IConversationStorage;
    /** A new key for a local turn. */
    newKey(): string;
    /** A turn the panel read ended, failed or lost its connection. */
    onSettled(): void;
    /** How long writes to the storage are bundled while an answer streams. */
    saveDelayMs?: number;
}

export interface IPanelSession {
    /** The panel is mounted: load the conversation, read its running turns, ask the question once. */
    attach(question: string, via?: PalettePanelVia): void;
    /**
     * A question from the palette, by how the entry was chosen: "search" starts a new conversation
     * with it (as "New question" does, then asks), "command" follows up on the kept one, and
     * "resume" (or an empty question) only opens it.
     */
    ask(question: string, via: PalettePanelVia): void;
    /** The panel is unmounted: hand the running turns to the keeper. */
    detach(): void;
    /** Asks a question of the conversation; nothing while an answer runs. The composer is empty afterwards. */
    send(text: string): Promise<void>;
    /** Stops the running answer. */
    stop(): Promise<void>;
    /** Reads a lost turn again, or sends the question of a failed turn again. */
    retry(turn: ILocalTurn): void;
    /** Starts over: stops what runs and forgets the conversation. */
    clear(): void;
}

const SAVE_DELAY_MS = 300;

/** The reason of a refused start: the app's own, else the one its status stands for. */
function refusalReason(status: number | undefined, reason: string | undefined): string | undefined {
    if (reason) return reason;
    if (status === 429) return "limit";
    if (status === 413) return "size";
    if (status === 400) return "invalid";
    return undefined;
}

const isEmpty = (state: IChatState): boolean => state.turns.length === 0 && state.draft === "" && state.queued === undefined;

/** A draft with another text below it. */
const joined = (draft: string, text: string): string => (draft.trim() === "" ? text : `${draft}\n\n${text}`);

export function createPanelSession(options: IPanelSessionOptions): IPanelSession {
    const { store, atoms, client, keeper, page, storage, newKey, onSettled } = options;
    const { waiting } = page;
    // An empty chat is not kept: its key goes from the tab's storage.
    const saver = createSaver((state) => (isEmpty(state) ? clearConversation(storage) : saveConversation(storage, state)), options.saveDelayMs ?? SAVE_DELAY_MS);
    /** The turns this panel reads, each with what stops the read. */
    const readers = new Map<string, AbortController>();
    let attached = false;
    let asked = false;
    let unsubscribe: (() => void) | undefined;

    const state = (): IChatState => store.get(atoms.state);
    const dispatch = (action: ChatAction) => store.set(atoms.dispatch, action);

    /** Applies an action to the conversation in the storage: how the keeper's reads land while no panel is there. */
    const applyStored = (action: ChatAction) => saveConversation(storage, reduceChat(loadConversation(storage, waiting), action));

    /** Reads a turn while the panel is mounted. */
    async function follow(turnId: string, after: number): Promise<void> {
        readers.get(turnId)?.abort();
        const controller = new AbortController();
        readers.set(turnId, controller);
        let ended = false;
        /** The user asked to stop the turn: its end is no news. */
        let stoppedByUser = false;
        const end = await client.read(turnId, {
            after,
            signal: controller.signal,
            onEvents: (events, next) => {
                if (state().turns.some((turn) => turn.turnId === turnId && turn.status === "stopping")) stoppedByUser = true;
                dispatch({ type: "events", turnId, events, next });
            },
            onEnded: (known) => {
                ended = true;
                if (state().turns.some((turn) => turn.turnId === turnId && turn.status === "stopping")) stoppedByUser = true;
                dispatch({ type: "ended", turnId, state: known.state });
            },
        });
        if (readers.get(turnId) === controller) readers.delete(turnId);
        if (end === "aborted" || controller.signal.aborted) return;
        if (state().turns.some((turn) => turn.turnId === turnId && turn.status === "stopping")) stoppedByUser = true;
        if (end === "gone" && !ended) dispatch({ type: "gone", turnId });
        if (end === "lost") {
            const turn = state().turns.find((other) => other.turnId === turnId);
            if (turn) dispatch({ type: "failed", key: turn.key, message: "", reason: "lost", lost: true });
        }
        if (!stoppedByUser) onSettled();
        sendQueued();
    }

    /** Sends the palette's question once no answer runs any more. */
    function sendQueued(): void {
        const { queued } = state();
        if (queued === undefined || !attached || isBusy(state())) return;
        dispatch({ type: "queue", text: undefined });
        void send(queued);
    }

    /** Gives a running turn to the keeper, which reads it into the storage until it ends. */
    function handOver(turnId: string, after: number): void {
        keeper.keep(turnId, async (signal) => {
            let ended = false;
            const end = await client.read(turnId, {
                after,
                signal,
                onEvents: (events, next) => applyStored({ type: "events", turnId, events, next }),
                onEnded: (known) => {
                    ended = true;
                    applyStored({ type: "ended", turnId, state: known.state });
                },
            });
            if (end === "gone" && !ended) applyStored({ type: "gone", turnId });
            if (end === "lost") {
                const turn = loadConversation(storage, waiting).turns.find((other) => other.turnId === turnId);
                if (turn) applyStored({ type: "failed", key: turn.key, message: "", reason: "lost", lost: true });
            }
        });
    }

    const stopTurn = (turnId: string) => { void client.stop(turnId).catch(() => undefined); };

    /** Applies a start to this panel's chat; false when the chat no longer holds its question. */
    function take(key: string, result: StartResult): boolean {
        if (!state().turns.some((turn) => turn.key === key)) return false;
        if ("refused" in result) {
            dispatch({ type: "failed", key, message: result.message ?? "", reason: refusalReason(result.status, result.reason) });
            // The question did not go out: it goes back into the field, unless something new was typed there.
            if (state().draft.trim() === "") dispatch({ type: "draft", text: state().turns.find((turn) => turn.key === key)?.text ?? "" });
            onSettled();
            sendQueued();
            return true;
        }
        dispatch({ type: "started", key, turnId: result.turnId });
        void follow(result.turnId, 0);
        return true;
    }
    const taker: IStartTaker = { take };

    /** Where a start lands: in the panel shown now, else in the stored conversation; a start whose question is gone is stopped. */
    function land(key: string, result: StartResult): void {
        const shown = page.shown;
        if (shown ? shown.take(key, result) : landStored(key, result)) return;
        if (!("refused" in result)) stopTurn(result.turnId);
    }

    /** Writes only the start's own result into the stored conversation; false when it no longer holds the question. */
    function landStored(key: string, result: StartResult): boolean {
        if (!loadConversation(storage, waiting).turns.some((turn) => turn.key === key)) return false;
        if ("refused" in result) {
            applyStored({ type: "failed", key, message: result.message ?? "", reason: refusalReason(result.status, result.reason) });
            const stored = loadConversation(storage, waiting);
            const question = stored.turns.find((turn) => turn.key === key)?.text ?? "";
            if (stored.draft.trim() === "") applyStored({ type: "draft", text: question });
            return true;
        }
        applyStored({ type: "started", key, turnId: result.turnId });
        handOver(result.turnId, 0);
        return true;
    }

    async function send(text: string): Promise<void> {
        const current = state();
        if (text.trim() === "" || isBusy(current)) return;
        const key = newKey();
        if (text.length > MAX_TEXT_LENGTH) {
            // The app would refuse it: the text goes back, to be shortened.
            dispatch({ type: "send", key, text });
            dispatch({ type: "failed", key, message: "", reason: "length" });
            dispatch({ type: "draft", text });
            return;
        }
        const { history, dropped } = historyFor(current.turns, text);
        dispatch({ type: "send", key, text, ...(dropped > 0 ? { dropped } : {}) });
        waiting.add(key);
        const result = await client.start(text, history);
        if (!("refused" in result)) page.started.add(result.turnId);
        // Still waiting while it lands, so a stored conversation keeps the question.
        land(key, result);
        waiting.delete(key);
    }

    /** Carries out a question from the palette by how the entry was chosen. */
    function ask(question: string, via: PalettePanelVia): void {
        if (via === "search") {
            // A normal search starts something new: the kept conversation goes, as on "New question".
            clear();
        }
        if (via === "resume" || question.trim() === "") return;
        if (isBusy(state())) {
            // One question waits at a time: an older one moves into the draft, so nothing is lost.
            const older = state().queued;
            if (older !== undefined) dispatch({ type: "draft", text: joined(state().draft, older) });
            dispatch({ type: "queue", text: question });
            return;
        }
        void send(question);
    }

    /** Starts over: stops the running turns this page started and forgets the conversation. */
    function clear(): void {
        const current = state();
        for (const { turnId } of runningTurns(current)) {
            readers.get(turnId)?.abort();
            keeper.release(turnId);
            if (page.started.has(turnId)) stopTurn(turnId);
        }
        readers.clear();
        for (const turn of current.turns) waiting.delete(turn.key);
        dispatch({ type: "clear" });
        saver.cancel();
        clearConversation(storage);
    }

    return {
        attach(question, via = "command") {
            if (attached) return;
            attached = true;
            page.shown = taker;
            // Take the running turns back from the keeper before reading what it wrote.
            for (const { turnId } of runningTurns(loadConversation(storage, waiting))) keeper.release(turnId);
            const loaded = loadConversation(storage, waiting);
            store.set(atoms.state, loaded);
            unsubscribe = store.sub(atoms.state, () => saver.save(state()));
            const first = !asked;
            asked = true;
            if (first && via === "search") {
                // A normal search starts a new conversation: the kept one goes before any of it is
                // read or sent, so a question that waited in it is dropped, not sent and stopped.
                ask(question, via);
                return;
            }
            for (const { turnId, next } of runningTurns(loaded)) void follow(turnId, next);
            // A question that waited while no panel was there goes out once nothing runs.
            sendQueued();

            if (first) ask(question, via);
        },

        ask,

        detach() {
            if (!attached) return;
            attached = false;
            if (page.shown === taker) page.shown = null;
            unsubscribe?.();
            unsubscribe = undefined;
            saver.cancel();
            // A waiting question stays in the conversation: the next panel sends it.
            const current = state();
            // An empty chat (after "New question") is not written back.
            if (isEmpty(current)) clearConversation(storage);
            else saveConversation(storage, current);
            for (const controller of readers.values()) controller.abort();
            readers.clear();
            for (const { turnId, next } of runningTurns(current)) handOver(turnId, next);
        },

        send,

        async stop() {
            const turn = state().turns.find((other) => other.status === "running" && other.turnId !== undefined);
            if (!turn?.turnId) return;
            dispatch({ type: "stopping", turnId: turn.turnId });
            try {
                await client.stop(turn.turnId);
            } catch {
                // The turn ends anyway when nobody reads it; its events say how.
            }
        },

        retry(turn) {
            if (turn.lost && turn.turnId) {
                dispatch({ type: "resumed", turnId: turn.turnId, text: turn.text });
                void follow(turn.turnId, turn.next);
                return;
            }
            dispatch({ type: "dismiss", key: turn.key });
            void send(turn.text);
        },

        clear,
    };
}
