import { describe, expect, it } from "@jest/globals";
import { createStore } from "jotai";
import type { TurnEvent } from "../../chat/turnEvents.js";
import type { IHistoryMessage } from "../../chat/turnInput.js";
import { MAX_TEXT_LENGTH } from "../../chat/turnInput.js";
import type { IChatAtoms, IChatState } from "./chatState.js";
import { createChatAtoms } from "./chatState.js";
import type { IConversationStorage } from "./conversationStorage.js";
import { CONVERSATION_KEY, loadConversation, saveConversation } from "./conversationStorage.js";
import type { IPanelSessionOptions } from "./panelSession.js";
import { createPanelPage, createPanelSession } from "./panelSession.js";
import type { IEndedTurn, IReadOptions, IStartRefusal, ITurnClient, ReadEnd } from "./turnClient.js";
import { createTurnKeeper } from "./turnKeeper.js";

/**
 * @file Specs of the palette panel's session: the question typed in the palette starts the first
 * turn at once, or goes out as a follow-up of the conversation the tab keeps, after the answer that
 * still runs. Whenever a question goes out, the follow-up field is empty afterwards; one that could
 * not go out (too long, refused) goes back into it. An empty question opens the conversation and
 * sends nothing. Follow-ups send the earlier questions and answers. The panel reads
 * its turns while it is mounted, also while the palette is closed, and says when one ended. When it
 * is unmounted the keeper reads on into the tab's storage, and the next panel takes the turn back.
 * A refused start, a lost connection and a turn without provider keep their reason; a question
 * that is too long is not sent. "New question" stops what this page started and forgets the
 * conversation. A start that comes back after its panel left lands in the panel shown then, or in
 * the tab's storage, and is stopped when its question is gone. An answer the user stopped is no news.
 * A question from a normal search starts a new conversation and drops a question that waited in the
 * kept one without sending it; by a command the waiting question goes out first.
 */

const T1 = "0b0e7c5e-3f0a-4c0e-9d57-0d6c1f1f2a10";
const T2 = "7d1b6f0a-52a4-4b53-8f2e-6a55f0f6b9a1";

function memory(): IConversationStorage {
    const values: Record<string, string> = {};
    return {
        getItem: (key) => (key in values ? values[key] : null),
        setItem: (key, value) => { values[key] = value; },
        removeItem: (key) => { delete values[key]; },
    };
}

/** A read the test drives: it hands out events and ends when told. */
interface IOpenRead {
    turnId: string;
    after: number;
    options: IReadOptions;
    end(result: ReadEnd): void;
}

/** A turn client whose starts and reads the test answers. */
function fakeClient() {
    const starts: Array<{ question: string; history: IHistoryMessage[]; answer(result: { turnId: string } | IStartRefusal): void }> = [];
    const reads: IOpenRead[] = [];
    const stops: string[] = [];
    const client: ITurnClient = {
        start: (question, history) => new Promise((resolve) => { starts.push({ question, history, answer: resolve }); }),
        stop: async (turnId) => { stops.push(turnId); },
        read: (turnId, options) => new Promise<ReadEnd>((resolve) => {
            const read: IOpenRead = { turnId, after: options.after ?? 0, options, end: resolve };
            reads.push(read);
            options.signal?.addEventListener("abort", () => resolve("aborted"));
        }),
    };
    return { client, starts, reads, stops };
}

/** Lets promises settle. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function text(seq: number, value: string): TurnEvent {
    return { seq, type: "text", text: value };
}

function setup(options: Partial<IPanelSessionOptions> = {}) {
    const store = createStore();
    const atoms = createChatAtoms();
    const fake = fakeClient();
    const keeper = createTurnKeeper();
    const page = createPanelPage();
    const storage = memory();
    let settled = 0;
    let keys = 0;
    const make = (own: IChatAtoms = atoms) => createPanelSession({
        store,
        atoms: own,
        client: fake.client,
        keeper,
        page,
        storage,
        newKey: () => `k${++keys}`,
        onSettled: () => { settled += 1; },
        saveDelayMs: 0,
        ...options,
    });
    const session = make();
    /** A second panel with its own atoms, as each mounted panel has in the page. */
    const makeOwn = () => {
        const own = createChatAtoms();
        return { session: make(own), state: (): IChatState => store.get(own.state) };
    };
    return { store, atoms, session, make, makeOwn, keeper, page, storage, ...fake, settled: () => settled, state: (): IChatState => store.get(atoms.state) };
}

/** Starts the first turn of a session and hands it the turn id. */
async function firstTurn(context: ReturnType<typeof setup>, question = "Who is ACME?", turnId = T1) {
    context.session.attach(question);
    await settle();
    context.starts.at(-1)?.answer({ turnId });
    await settle();
}

describe("createPanelSession", () => {

    describe("the question from the palette", () => {

        it("starts the first turn at once, without history, and reads it", async () => {
            const context = setup();

            await firstTurn(context);

            expect(context.starts.map(({ question, history }) => ({ question, history }))).toEqual([{ question: "Who is ACME?", history: [] }]);
            expect(context.reads.map(({ turnId, after }) => ({ turnId, after }))).toEqual([{ turnId: T1, after: 0 }]);
            expect(context.state().turns[0]).toMatchObject({ text: "Who is ACME?", turnId: T1, status: "running" });
        });

        it("is a follow-up of the conversation the tab keeps", async () => {
            const context = setup();
            await firstTurn(context);
            context.reads[0].options.onEvents([text(0, "A customer."), { seq: 1, type: "done", state: "done" }], 2);
            context.reads[0].end("done");
            await settle();
            context.session.detach();

            const next = context.make();
            next.attach("Since when?");
            await settle();

            expect(context.starts[1]).toMatchObject({
                question: "Since when?",
                history: [{ role: "user", text: "Who is ACME?" }, { role: "assistant", text: "A customer." }],
            });
        });

        it("goes out after the answer that still runs, and the follow-up field is empty afterwards", async () => {
            const context = setup();
            await firstTurn(context);
            context.store.set(context.atoms.dispatch, { type: "draft", text: "half a thought" });
            context.session.detach();

            const next = context.make();
            next.attach("Another one");
            await settle();

            expect(context.starts).toHaveLength(1);
            expect(context.state().draft).toBe("half a thought");

            const read = context.reads.at(-1);
            read?.options.onEvents([text(0, "Done."), { seq: 1, type: "done", state: "done" }], 2);
            read?.end("done");
            await settle();

            expect(context.starts[1]).toMatchObject({ question: "Another one", history: [{ role: "user", text: "Who is ACME?" }, { role: "assistant", text: "Done." }] });
            expect(context.state().draft).toBe("");
        });

        it("waits in the chat, shown as waiting, and in the tab's storage when the panel closes first", async () => {
            const context = setup();
            await firstTurn(context);
            context.store.set(context.atoms.dispatch, { type: "draft", text: "half a thought" });
            context.session.detach();

            const next = context.make();
            next.attach("Another one");
            expect(context.state().queued).toBe("Another one");
            next.detach();

            expect(context.starts).toHaveLength(1);
            expect(loadConversation(context.storage)).toMatchObject({ draft: "half a thought", queued: "Another one" });
        });

        it("waiting, goes out when the next panel opens after the answer ended", async () => {
            const context = setup();
            await firstTurn(context);
            context.session.detach();
            const second = context.make();
            second.attach("Another one");
            second.detach();
            await settle();
            const kept = context.reads.at(-1);
            kept?.options.onEvents([{ seq: 0, type: "done", state: "done" }], 1);
            kept?.end("done");
            await settle();

            const third = context.make();
            third.attach("");
            await settle();

            expect(context.starts[1]?.question).toBe("Another one");
            expect(context.state().queued).toBeUndefined();
        });

        it("waiting, survives a remount of the panel and goes out when the answer ended", async () => {
            const context = setup();
            await firstTurn(context);
            context.session.detach();
            const next = context.make();
            next.attach("Another one");
            next.detach();
            next.attach("Another one");
            await settle();

            const read = context.reads.at(-1);
            read?.options.onEvents([{ seq: 0, type: "done", state: "done" }], 1);
            read?.end("done");
            await settle();

            expect(context.starts.map(({ question }) => question)).toEqual(["Who is ACME?", "Another one"]);
        });

        it("waiting, is dropped by New question", async () => {
            const context = setup();
            await firstTurn(context);
            context.session.detach();
            const next = context.make();
            next.attach("Another one");

            next.clear();
            await settle();

            expect(context.state().queued).toBeUndefined();
            expect(context.starts).toHaveLength(1);
            expect(loadConversation(context.storage).queued).toBeUndefined();
        });

        it("goes out as a follow-up while the follow-up field holds a draft, which is dropped", async () => {
            const context = setup();
            saveConversation(context.storage, {
                draft: "half a thought",
                turns: [{ key: "a", turnId: T1, text: "Who is ACME?", answer: "A customer.", reasoning: "", tools: [], status: "done", next: 2 }],
            });
            const session = context.make();

            session.attach("Since when?");
            await settle();

            expect(context.starts[0]).toMatchObject({ question: "Since when?", history: [{ role: "user", text: "Who is ACME?" }, { role: "assistant", text: "A customer." }] });
            expect(context.state().draft).toBe("");
            context.starts[0].answer({ turnId: T2 });
            await settle();
            await settle();
            expect(loadConversation(context.storage).draft).toBe("");
        });

        it("empty, opens the kept conversation and sends nothing, with its draft", async () => {
            const context = setup();
            saveConversation(context.storage, {
                draft: "half a thought",
                turns: [{ key: "a", turnId: T1, text: "Who is ACME?", answer: "A customer.", reasoning: "", tools: [], status: "done", next: 2 }],
            });
            const session = context.make();

            session.attach("");
            await settle();

            expect(context.starts).toEqual([]);
            expect(context.state()).toMatchObject({ draft: "half a thought", turns: [{ text: "Who is ACME?" }] });
        });

        it("is sent once, also when the panel attaches again", async () => {
            const context = setup();
            await firstTurn(context);
            context.session.detach();
            context.session.attach("Who is ACME?");
            await settle();

            expect(context.starts).toHaveLength(1);
        });

        it("starts nothing for an empty question", async () => {
            const context = setup();

            context.session.attach("  ");
            await settle();

            expect(context.starts).toEqual([]);
        });
    });

    describe("a running answer", () => {

        it("shows its events and says when it ended", async () => {
            const context = setup();
            await firstTurn(context);

            context.reads[0].options.onEvents([text(0, "Hello"), { seq: 1, type: "done", state: "done" }], 2);
            context.reads[0].end("done");
            await settle();

            expect(context.state().turns[0]).toMatchObject({ answer: "Hello", status: "done", next: 2 });
            expect(context.settled()).toBe(1);
        });

        it("keeps the conversation in the tab's storage", async () => {
            const context = setup();
            await firstTurn(context);
            context.reads[0].options.onEvents([text(0, "Hello")], 1);
            await settle();

            expect(loadConversation(context.storage).turns[0]).toMatchObject({ text: "Who is ACME?", answer: "Hello", next: 1, status: "running" });
        });

        it("is stopped by stop()", async () => {
            const context = setup();
            await firstTurn(context);

            await context.session.stop();

            expect(context.stops).toEqual([T1]);
            expect(context.state().turns[0].status).toBe("stopping");
        });

        it("is lost when the app cannot be reached, and read again by retry", async () => {
            const context = setup();
            await firstTurn(context);
            context.reads[0].options.onEvents([text(0, "Hel")], 1);
            context.reads[0].end("lost");
            await settle();

            expect(context.state().turns[0]).toMatchObject({ status: "error", lost: true, reason: "lost" });
            expect(context.settled()).toBe(1);

            context.session.retry(context.state().turns[0]);
            await settle();

            expect(context.reads[1]).toMatchObject({ turnId: T1, after: 1 });
            expect(context.state().turns[0].status).toBe("running");
        });

        it("stays as it ended when the app only knows how it ended", async () => {
            const context = setup();
            await firstTurn(context);

            const ended: IEndedTurn = { state: "done" };
            context.reads[0].options.onEnded?.(ended);
            context.reads[0].end("gone");
            await settle();

            expect(context.state().turns[0]).toMatchObject({ status: "done", text: "Who is ACME?" });
        });

        it("gives its question back when it is gone without a trace", async () => {
            const context = setup();
            await firstTurn(context);

            context.reads[0].end("gone");
            await settle();

            expect(context.state()).toEqual({ turns: [], draft: "Who is ACME?" });
        });
    });

    describe("a refused start", () => {

        it("keeps the app's reason and message", async () => {
            const context = setup();
            context.session.attach("Hi");
            await settle();

            context.starts[0].answer({ refused: true, status: 429, reason: "limit", message: "Too many answers are running." });
            await settle();

            expect(context.state().turns[0]).toMatchObject({ status: "error", reason: "limit", error: "Too many answers are running." });
            expect(context.reads).toEqual([]);
        });

        it("puts the refused question back into the empty follow-up field", async () => {
            const context = setup();
            context.session.attach("Hi");
            await settle();

            context.starts[0].answer({ refused: true, status: 429, reason: "limit", message: "Too many." });
            await settle();

            expect(context.state().draft).toBe("Hi");
        });

        it("names the reason by the status when the app gave none", async () => {
            const context = setup();
            context.session.attach("Hi");
            await settle();

            context.starts[0].answer({ refused: true, status: 413, reason: undefined, message: undefined });
            await settle();

            expect(context.state().turns[0]).toMatchObject({ status: "error", reason: "size" });
        });

        it("is sent again by retry, without the failed turn", async () => {
            const context = setup();
            context.session.attach("Hi");
            await settle();
            context.starts[0].answer({ refused: true, status: 429, reason: "limit", message: "Too many." });
            await settle();

            context.session.retry(context.state().turns[0]);
            await settle();

            expect(context.starts[1]).toMatchObject({ question: "Hi", history: [] });
            expect(context.state().turns).toHaveLength(1);
        });
    });

    describe("leaving and coming back", () => {

        it("hands a running turn to the keeper, which reads on into the tab's storage", async () => {
            const context = setup();
            await firstTurn(context);
            context.reads[0].options.onEvents([text(0, "Hel")], 1);

            context.session.detach();
            await settle();

            expect(context.reads[0].options.signal?.aborted).toBe(true);
            expect(context.keeper.keeps(T1)).toBe(true);
            expect(context.reads[1]).toMatchObject({ turnId: T1, after: 1 });

            context.reads[1].options.onEvents([text(1, "lo"), { seq: 2, type: "done", state: "done" }], 3);
            context.reads[1].end("done");
            await settle();

            expect(loadConversation(context.storage).turns[0]).toMatchObject({ answer: "Hello", status: "done", next: 3 });
            expect(context.keeper.keeps(T1)).toBe(false);
        });

        it("takes a running turn back from the keeper and reads on where the storage stands", async () => {
            const context = setup();
            await firstTurn(context);
            context.session.detach();
            await settle();
            context.reads[1].options.onEvents([text(0, "Hel")], 1);

            const next = context.make();
            next.attach("");
            await settle();

            expect(context.keeper.keeps(T1)).toBe(false);
            expect(context.reads[1].options.signal?.aborted).toBe(true);
            expect(context.reads[2]).toMatchObject({ turnId: T1, after: 1 });
            expect(context.state().turns[0].answer).toBe("Hel");
        });

        it("hands over a turn whose start came back after the panel left", async () => {
            const context = setup();
            context.session.attach("Hi");
            await settle();
            context.session.detach();

            context.starts[0].answer({ turnId: T2 });
            await settle();

            expect(context.keeper.keeps(T2)).toBe(true);
            expect(loadConversation(context.storage).turns[0]).toMatchObject({ turnId: T2, status: "running" });
        });
    });

    describe("a new question", () => {

        it("stops what runs and forgets the conversation", async () => {
            const context = setup();
            await firstTurn(context);

            context.session.clear();
            await settle();

            expect(context.stops).toEqual([T1]);
            expect(context.reads[0].options.signal?.aborted).toBe(true);
            expect(context.state()).toEqual({ turns: [], draft: "" });
            expect(loadConversation(context.storage)).toEqual({ turns: [], draft: "" });
        });

        it("drops a start that comes back after the conversation was cleared, and stops its turn", async () => {
            const context = setup();
            context.session.attach("Hi");
            await settle();
            context.session.clear();

            context.starts[0].answer({ turnId: T2 });
            await settle();

            expect(context.stops).toEqual([T2]);
            expect(context.state().turns).toEqual([]);
            expect(context.reads).toEqual([]);
        });
    });

    describe("follow-ups", () => {

        it("typed in the follow-up field, leave it empty once sent", async () => {
            const context = setup();
            await firstTurn(context);
            context.reads[0].options.onEvents([{ seq: 0, type: "done", state: "done" }], 1);
            context.reads[0].end("done");
            await settle();
            context.store.set(context.atoms.dispatch, { type: "draft", text: "Since when?" });

            const sent = context.session.send("Since when?");
            expect(context.state().draft).toBe("");
            await settle();
            context.starts[1].answer({ turnId: T2 });
            await sent;
            await settle();

            expect(context.state().draft).toBe("");
            expect(loadConversation(context.storage).draft).toBe("");
        });

        it("send the earlier questions and answers, and keep how many were left out", async () => {
            const context = setup();
            saveConversation(context.storage, {
                draft: "",
                turns: [
                    { key: "a", turnId: T1, text: "q".repeat(30_000), answer: "x".repeat(30_000), reasoning: "", tools: [], status: "done", next: 2 },
                ],
            });
            const session = context.make();
            session.attach("");
            await settle();

            await Promise.all([session.send("y".repeat(10_000)), settle().then(() => context.starts[0].answer({ turnId: T2 }))]);

            expect(context.starts[0].history).toEqual([]);
            expect(context.state().turns[1]).toMatchObject({ dropped: 2, turnId: T2 });
        });

        it("send nothing while an answer runs", async () => {
            const context = setup();
            await firstTurn(context);

            await context.session.send("More?");

            expect(context.starts).toHaveLength(1);
        });
    });

    describe("a start that comes back after its panel left", () => {

        it("lands in the panel shown now, which keeps the new question in the composer and reads the turn", async () => {
            const context = setup();
            context.session.attach("First");
            await settle();
            context.session.detach();
            const second = context.makeOwn();
            second.session.attach("Second");
            await settle();

            expect(context.starts).toHaveLength(1);
            expect(second.state()).toMatchObject({ draft: "", turns: [{ text: "First", status: "starting" }] });

            context.starts[0].answer({ turnId: T1 });
            await settle();
            // The panel writes its storage on the next tick.
            await settle();

            expect(second.state().turns[0]).toMatchObject({ text: "First", turnId: T1, status: "running" });
            expect(context.reads.map(({ turnId }) => turnId)).toEqual([T1]);
            expect(context.keeper.keeps(T1)).toBe(false);
            expect(loadConversation(context.storage).turns[0]).toMatchObject({ turnId: T1, status: "running" });

            // The question of the second panel goes out once the first answer ended.
            context.reads[0].options.onEvents([{ seq: 0, type: "done", state: "done" }], 1);
            context.reads[0].end("done");
            await settle();
            expect(context.starts[1]?.question).toBe("Second");
        });

        it("lands in the tab's storage when no panel is shown, next to what another panel wrote", async () => {
            const context = setup();
            context.session.attach("First");
            await settle();
            context.session.detach();
            const second = context.makeOwn();
            second.session.attach("Second");
            await settle();
            second.session.detach();

            context.starts[0].answer({ turnId: T1 });
            await settle();

            expect(loadConversation(context.storage)).toMatchObject({ draft: "", queued: "Second", turns: [{ text: "First", turnId: T1, status: "running" }] });
            expect(context.keeper.keeps(T1)).toBe(true);
        });

        it("writes only its own refusal into the tab's storage", async () => {
            const context = setup();
            context.session.attach("First");
            await settle();
            context.session.detach();
            const second = context.makeOwn();
            second.session.attach("Second");
            await settle();
            second.session.detach();

            context.starts[0].answer({ refused: true, status: 429, reason: "limit", message: "Too many." });
            await settle();

            // The refused question goes back into the empty field, so it is not lost.
            expect(loadConversation(context.storage)).toMatchObject({ draft: "First", queued: "Second", turns: [{ text: "First", status: "error", reason: "limit" }] });
        });

        it("is stopped when the conversation was started over in the meantime", async () => {
            const context = setup();
            context.session.attach("First");
            await settle();
            context.session.detach();
            const second = context.makeOwn();
            second.session.attach("");
            second.session.clear();
            second.session.detach();

            context.starts[0].answer({ turnId: T1 });
            await settle();

            expect(context.stops).toEqual([T1]);
            expect(context.keeper.keeps(T1)).toBe(false);
            expect(context.storage.getItem(CONVERSATION_KEY)).toBeNull();
        });
    });

    describe("a question that is too long", () => {

        it("is not sent: the turn says why and the text goes back into the composer", async () => {
            const context = setup();
            const long = "x".repeat(MAX_TEXT_LENGTH + 1);

            context.session.attach(long);
            await settle();

            expect(context.starts).toEqual([]);
            expect(context.state().turns[0]).toMatchObject({ status: "error", reason: "length" });
            expect(context.state().draft).toBe(long);
        });

        it("refused by the app (400) is not worth another try", async () => {
            const context = setup();
            context.session.attach("Hi");
            await settle();

            context.starts[0].answer({ refused: true, status: 400, reason: undefined, message: "A question needs a text." });
            await settle();

            expect(context.state().turns[0]).toMatchObject({ status: "error", reason: "invalid" });
        });
    });

    describe("after a new question", () => {

        it("the panel that closes writes nothing back into the tab's storage", async () => {
            const context = setup();
            await firstTurn(context);

            context.session.clear();
            context.session.detach();

            expect(context.storage.getItem(CONVERSATION_KEY)).toBeNull();
        });
    });

    describe("an answer the user stopped", () => {

        it("is no news when the app only says how it ended", async () => {
            const context = setup();
            await firstTurn(context);
            await context.session.stop();

            context.reads[0].options.onEnded?.({ state: "stopped" });
            context.reads[0].end("gone");
            await settle();

            expect(context.state().turns[0].status).toBe("stopped");
            expect(context.settled()).toBe(0);
        });

        it("is no news when it ends", async () => {
            const context = setup();
            await firstTurn(context);
            await context.session.stop();

            context.reads[0].options.onEvents([{ seq: 0, type: "done", state: "stopped" }], 1);
            context.reads[0].end("done");
            await settle();

            expect(context.state().turns[0].status).toBe("stopped");
            expect(context.settled()).toBe(0);
        });
    });

    describe("a duplicated browser tab", () => {

        it("does not stop a running turn this page did not start when it starts over", async () => {
            const context = setup();
            saveConversation(context.storage, {
                draft: "",
                turns: [{ key: "a", turnId: T1, text: "Copied?", answer: "Par", reasoning: "", tools: [], status: "running", next: 1 }],
            });
            const session = context.make();
            session.attach("");
            await settle();

            session.clear();
            await settle();

            expect(context.stops).toEqual([]);
            expect(context.reads[0].options.signal?.aborted).toBe(true);
        });
    });

    describe("how the panel was opened", () => {

        const kept = (context: ReturnType<typeof setup>) => saveConversation(context.storage, {
            draft: "half a thought",
            turns: [{ key: "a", turnId: T1, text: "Who is ACME?", answer: "A customer.", reasoning: "", tools: [], status: "done", next: 2 }],
        });

        it("from a search, starts a new conversation with the question instead of following up", async () => {
            const context = setup();
            kept(context);
            const session = context.make();

            session.attach("What is new?", "search");
            await settle();

            expect(context.starts[0]).toMatchObject({ question: "What is new?", history: [] });
            expect(context.state().turns.map((turn) => turn.text)).toEqual(["What is new?"]);
            expect(context.state().draft).toBe("");
        });

        it("from a search, stops the running answer this page started, as New question does", async () => {
            const context = setup();
            await firstTurn(context);

            context.session.ask("Something else", "search");
            await settle();

            expect(context.stops).toEqual([T1]);
            expect(context.starts.map(({ question, history }) => ({ question, history }))).toEqual([
                { question: "Who is ACME?", history: [] },
                { question: "Something else", history: [] },
            ]);
        });

        it("from a search, drops a question that waited in the kept conversation and never sends it", async () => {
            const context = setup();
            saveConversation(context.storage, {
                draft: "",
                queued: "Old waiting one",
                turns: [{ key: "a", turnId: T1, text: "Who is ACME?", answer: "A customer.", reasoning: "", tools: [], status: "done", next: 2 }],
            });
            const session = context.make();

            session.attach("What is new?", "search");
            await settle();

            expect(context.starts.map(({ question, history }) => ({ question, history }))).toEqual([{ question: "What is new?", history: [] }]);
            expect(context.state().queued).toBeUndefined();
            context.starts[0].answer({ turnId: T2 });
            await settle();
            expect(context.stops).toEqual([]);
            expect(loadConversation(context.storage).queued).toBeUndefined();
        });

        it("by a command, sends a question that waited in the kept conversation first", async () => {
            const context = setup();
            saveConversation(context.storage, {
                draft: "",
                queued: "Old waiting one",
                turns: [{ key: "a", turnId: T1, text: "Who is ACME?", answer: "A customer.", reasoning: "", tools: [], status: "done", next: 2 }],
            });
            const session = context.make();

            session.attach("Since when?", "command");
            await settle();

            expect(context.starts.map(({ question }) => question)).toEqual(["Old waiting one"]);
            expect(context.state().queued).toBe("Since when?");
        });

        it("by a command, follows up on the kept conversation", async () => {
            const context = setup();
            kept(context);
            const session = context.make();

            session.attach("Since when?", "command");
            await settle();

            expect(context.starts[0]?.history).toHaveLength(2);
        });

        it("by the row Continue, opens the kept conversation and sends nothing", async () => {
            const context = setup();
            kept(context);
            const session = context.make();

            session.attach("", "resume");
            await settle();

            expect(context.starts).toEqual([]);
            expect(context.state().turns).toHaveLength(1);
        });

        it("chosen again while mounted, takes the new request", async () => {
            const context = setup();
            kept(context);
            const session = context.make();
            session.attach("", "resume");
            await settle();

            session.ask("Since when?", "command");
            await settle();

            expect(context.starts[0]).toMatchObject({ question: "Since when?" });
            expect(context.starts[0]?.history).toHaveLength(2);
        });
    });
});
