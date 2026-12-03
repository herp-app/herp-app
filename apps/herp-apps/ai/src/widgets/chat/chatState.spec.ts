import { describe, expect, it } from "@jest/globals";
import { createStore } from "jotai";
import type { TurnEvent } from "../../chat/turnEvents.js";
import type { ChatAction, IChatState } from "./chatState.js";
import { EMPTY_CHAT, createChatAtoms, errorOf, isBusy, reduceChat, runningTurns } from "./chatState.js";

/**
 * @file Specs of the chat's state: the reducer that turns the user's actions and a turn's events
 * into the turns on screen (text deltas, the thinking text, tool lines, done, error, stop), keeps a
 * turn that ended while nobody read it, and puts the text back into the composer when a turn is gone
 * without a trace. Nothing is stored, so the local turns are the whole conversation. Also the atoms
 * one chat keeps this state in, and the reason of a failed turn among its events.
 */

const TURN = "0b0e7c5e-3f0a-4c0e-9d57-0d6c1f1f2a10";
const OTHER = "7d1b6f0a-52a4-4b53-8f2e-6a55f0f6b9a1";

/** The state after the actions, from an empty chat. */
function after(...actions: ChatAction[]): IChatState {
    return actions.reduce(reduceChat, EMPTY_CHAT);
}

const sent: ChatAction = { type: "send", key: "k1", text: "Hi" };
const started: ChatAction = { type: "started", key: "k1", turnId: TURN };
const events = (next: number, ...list: TurnEvent[]): ChatAction => ({ type: "events", turnId: TURN, events: list, next });

describe("reduceChat", () => {

    describe("the composer", () => {

        it("keeps the text being typed", () => {
            expect(after({ type: "draft", text: "Hel" }).draft).toBe("Hel");
        });

        it("turns the sent text into a starting turn and empties the composer", () => {
            const state = after({ type: "draft", text: "Hi" }, sent);

            expect(state.draft).toBe("");
            expect(state.turns).toEqual([{ key: "k1", text: "Hi", answer: "", reasoning: "", tools: [], status: "starting", next: 0 }]);
        });

        it("does not send an empty text or while a turn runs", () => {
            const empty = after({ type: "draft", text: "  " }, { type: "send", key: "k1", text: "  " });
            const busy = after(sent, { type: "draft", text: "More" });

            expect(empty.turns).toEqual([]);
            expect(reduceChat(busy, { type: "send", key: "k2", text: "More" })).toBe(busy);
        });
    });

    describe("a running turn", () => {

        it("runs once the app named it", () => {
            expect(after(sent, started).turns[0]).toMatchObject({ key: "k1", turnId: TURN, status: "running" });
        });

        it("appends text and thinking deltas", () => {
            const state = after(sent, started, events(3,
                { seq: 0, type: "reasoning", text: "Let me " },
                { seq: 1, type: "reasoning", text: "see." },
                { seq: 2, type: "text", text: "Hel" },
            ), events(4, { seq: 3, type: "text", text: "lo" }));

            expect(state.turns[0]).toMatchObject({ answer: "Hello", reasoning: "Let me see.", next: 4, status: "running" });
        });

        it("shows one line per tool call and moves it to its outcome", () => {
            const state = after(sent, started, events(4,
                { seq: 0, type: "tool", callId: "c1", title: "Find orders", state: "running" },
                { seq: 1, type: "tool", callId: "c2", title: "Find customers", state: "running" },
                { seq: 2, type: "tool", callId: "c1", title: "Find orders", state: "done" },
                { seq: 3, type: "tool", callId: "c2", title: "Find customers", state: "error" },
            ));

            expect(state.turns[0].tools).toEqual([
                { callId: "c1", title: "Find orders", state: "done" },
                { callId: "c2", title: "Find customers", state: "error" },
            ]);
        });

        it("ends as done, stopped or error with the done event", () => {
            for (const state of ["done", "stopped", "error"] as const) {
                const chat = after(sent, started, events(2, { seq: 0, type: "text", text: "Hello" }, { seq: 1, type: "done", state }));

                expect(chat.turns[0]).toMatchObject({ answer: "Hello", status: state });
                expect(isBusy(chat)).toBe(false);
            }
        });

        it("keeps the message of an error event", () => {
            const state = after(sent, started, events(2,
                { seq: 0, type: "error", message: "The provider refused the key." },
                { seq: 1, type: "done", state: "error" },
            ));

            expect(state.turns[0]).toMatchObject({ status: "error", error: "The provider refused the key." });
        });

        it("skips events it has already read", () => {
            const first = events(2, { seq: 0, type: "text", text: "Hel" }, { seq: 1, type: "text", text: "lo" });
            const again = events(3, { seq: 1, type: "text", text: "lo" }, { seq: 2, type: "text", text: "!" });
            const state = after(sent, started, first, again, first);

            expect(state.turns[0]).toMatchObject({ answer: "Hello!", next: 3 });
        });

        it("ignores events of a turn it does not show", () => {
            const state = after(sent, started);

            expect(reduceChat(state, { type: "events", turnId: OTHER, events: [{ seq: 0, type: "text", text: "x" }], next: 1 })).toBe(state);
        });

        it("is busy while a turn starts, runs or is being stopped", () => {
            expect(isBusy(EMPTY_CHAT)).toBe(false);
            expect(isBusy(after(sent))).toBe(true);
            expect(isBusy(after(sent, started))).toBe(true);
            expect(isBusy(after(sent, started, { type: "stopping", turnId: TURN }))).toBe(true);
        });

        it("marks a turn as being stopped until its done event", () => {
            const stopping = after(sent, started, { type: "stopping", turnId: TURN });
            const stopped = reduceChat(stopping, events(1, { seq: 0, type: "done", state: "stopped" }));

            expect(stopping.turns[0].status).toBe("stopping");
            expect(stopped.turns[0].status).toBe("stopped");
        });

        it("does not mark a turn that is over as being stopped", () => {
            const over = after(sent, started, events(1, { seq: 0, type: "done", state: "done" }));

            expect(reduceChat(over, { type: "stopping", turnId: TURN })).toBe(over);
        });
    });

    describe("after a reload", () => {

        it("shows the running turn with the user's text, read from the start", () => {
            const state = after({ type: "resumed", turnId: TURN, text: "Hi" });

            expect(state.turns).toEqual([{ key: TURN, turnId: TURN, text: "Hi", answer: "", reasoning: "", tools: [], status: "running", next: 0 }]);
        });

        it("does not show a turn twice", () => {
            const state = after(sent, started, events(1, { seq: 0, type: "text", text: "Hel" }));

            expect(reduceChat(state, { type: "resumed", turnId: TURN, text: "Hi" })).toBe(state);
        });

        it("runs a lost turn again where it stopped reading", () => {
            const lost = after(sent, started, events(1, { seq: 0, type: "text", text: "Hel" }), { type: "failed", key: "k1", message: "The connection to the assistant was lost.", lost: true });
            const state = reduceChat(lost, { type: "resumed", turnId: TURN, text: "Hi" });

            expect(lost.turns[0]).toMatchObject({ status: "error", lost: true, error: "The connection to the assistant was lost." });
            expect(state.turns[0]).toMatchObject({ status: "running", answer: "Hel", next: 1 });
            expect(state.turns[0].lost).toBeUndefined();
            expect(state.turns[0].error).toBeUndefined();
        });
    });

    describe("a turn that failed or is gone", () => {

        it("keeps a turn that could not start, with the reason", () => {
            const state = after(sent, { type: "failed", key: "k1", message: "Too many answers are running. Wait for one to end." });

            expect(state.turns[0]).toMatchObject({ text: "Hi", status: "error", error: "Too many answers are running. Wait for one to end." });
            expect(isBusy(state)).toBe(false);
        });

        it("removes a dismissed turn", () => {
            expect(after(sent, { type: "failed", key: "k1", message: "No." }, { type: "dismiss", key: "k1" }).turns).toEqual([]);
        });

        it("puts the text of a refused turn back into the composer", () => {
            const state = after(sent, { type: "rejected", key: "k1" });

            expect(state.turns).toEqual([]);
            expect(state.draft).toBe("Hi");
        });

        it("puts the text back into the composer when the turn is gone", () => {
            const state = after(sent, started, events(1, { seq: 0, type: "text", text: "Hel" }), { type: "gone", turnId: TURN });

            expect(state.turns).toEqual([]);
            expect(state.draft).toBe("Hi");
        });

        it("keeps what was typed since, when the turn is gone", () => {
            const state = after(sent, started, { type: "draft", text: "Next" }, { type: "gone", turnId: TURN });

            expect(state.draft).toBe("Next");
        });

        it("keeps a turn that ended while nobody read it, as it ended, without the text in the composer", () => {
            const state = after(sent, started, events(1, { seq: 0, type: "text", text: "Three" }), { type: "ended", turnId: TURN, state: "stopped" });

            expect(state.draft).toBe("");
            expect(state.turns).toEqual([expect.objectContaining({ turnId: TURN, text: "Hi", answer: "Three", status: "stopped" })]);
            expect(isBusy(state)).toBe(false);
        });

        it("ends a lost turn and takes its lost mark away", () => {
            const lost = after(sent, started, { type: "failed", key: "k1", message: "The connection to the assistant was lost.", lost: true });
            const state = reduceChat(lost, { type: "ended", turnId: TURN, state: "done" });

            expect(state.turns[0]).toMatchObject({ status: "done" });
            expect(state.turns[0]).not.toHaveProperty("lost");
            expect(state.turns[0]).not.toHaveProperty("error");
        });

        it("ignores the end of a turn it does not show", () => {
            const state = after(sent, started);

            expect(reduceChat(state, { type: "ended", turnId: OTHER, state: "done" })).toBe(state);
        });
    });

    describe("without stored conversations", () => {

        it("has no record to wait for and no closed conversation", () => {
            expect(EMPTY_CHAT).toEqual({ turns: [], draft: "" });
        });

        it("keeps a turn that is done: it stays on screen as part of the conversation", () => {
            const state = after(sent, started, events(2, { seq: 0, type: "text", text: "Hello" }, { seq: 1, type: "done", state: "done" }));

            expect(state.turns).toEqual([expect.objectContaining({ turnId: TURN, text: "Hi", answer: "Hello", status: "done" })]);
        });
    });
});

describe("createChatAtoms", () => {

    it("keeps the state of one widget instance and splits it for its parts", () => {
        const store = createStore();
        const atoms = createChatAtoms();

        store.set(atoms.dispatch, { type: "draft", text: "Hi" });
        expect(store.get(atoms.draft)).toBe("Hi");
        expect(store.get(atoms.busy)).toBe(false);

        store.set(atoms.dispatch, sent);
        store.set(atoms.dispatch, started);
        expect(store.get(atoms.draft)).toBe("");
        expect(store.get(atoms.busy)).toBe(true);
        expect(store.get(atoms.turns)).toHaveLength(1);
        expect(Object.keys(atoms).sort()).toEqual(["busy", "dispatch", "draft", "queued", "state", "turns"]);
        expect(store.get(atoms.state).turns[0].turnId).toBe(TURN);
    });

    it("gives the turns unchanged while the user types", () => {
        const store = createStore();
        const atoms = createChatAtoms();
        store.set(atoms.dispatch, sent);
        const turns = store.get(atoms.turns);

        store.set(atoms.dispatch, { type: "draft", text: "Next" });

        expect(store.get(atoms.turns)).toBe(turns);
    });

    it("keeps two instances apart", () => {
        const store = createStore();
        const one = createChatAtoms();
        const two = createChatAtoms();

        store.set(one.dispatch, sent);

        expect(store.get(one.turns)).toHaveLength(1);
        expect(store.get(two.turns)).toEqual([]);
    });
});

describe("errorOf", () => {

    it("gives the reason of a failed turn from its events", () => {
        expect(errorOf([{ seq: 0, type: "text", text: "a" }, { seq: 1, type: "error", message: "No AI provider is set up for the assistant." }, { seq: 2, type: "done", state: "error" }]))
            .toBe("No AI provider is set up for the assistant.");
    });

    it("gives nothing when no event is an error", () => {
        expect(errorOf([{ seq: 0, type: "text", text: "a" }, { seq: 1, type: "done", state: "done" }])).toBeUndefined();
        expect(errorOf([])).toBeUndefined();
    });
});

describe("runningTurns", () => {

    it("names the turns the app runs, with the offset to read on from", () => {
        const state = after(sent, started, events(2, { seq: 0, type: "text", text: "a" }, { seq: 1, type: "text", text: "b" }));

        expect(runningTurns(state)).toEqual([{ turnId: TURN, next: 2 }]);
        expect(runningTurns(reduceChat(state, { type: "stopping", turnId: TURN }))).toEqual([{ turnId: TURN, next: 2 }]);
    });

    it("leaves out a turn the app has not named, and one that ended, failed or was lost", () => {
        expect(runningTurns(after(sent))).toEqual([]);
        expect(runningTurns(after(sent, started, events(1, { seq: 0, type: "done", state: "done" })))).toEqual([]);
        expect(runningTurns(after(sent, started, { type: "failed", key: "k1", message: "lost", lost: true }))).toEqual([]);
        expect(runningTurns(EMPTY_CHAT)).toEqual([]);
    });
});

describe("the palette panel's additions", () => {

    it("keeps how many earlier messages a question left out", () => {
        const state = after({ type: "send", key: "k1", text: "Hi", dropped: 3 });

        expect(state.turns[0].dropped).toBe(3);
        expect(after(sent).turns[0].dropped).toBeUndefined();
    });

    it("keeps the reason of an error event", () => {
        const state = after(sent, started, events(2, { seq: 0, type: "error", message: "No provider.", reason: "provider" }, { seq: 1, type: "done", state: "error" }));

        expect(state.turns[0]).toMatchObject({ status: "error", error: "No provider.", reason: "provider" });
    });

    it("keeps the reason of a refused start", () => {
        const state = after(sent, { type: "failed", key: "k1", message: "Too many answers are running.", reason: "limit" });

        expect(state.turns[0]).toMatchObject({ status: "error", error: "Too many answers are running.", reason: "limit" });
    });

    it("drops the reason when a lost turn is read again", () => {
        const lost = after(sent, started, { type: "failed", key: "k1", message: "", reason: "lost", lost: true });

        expect(reduceChat(lost, { type: "resumed", turnId: TURN, text: "Hi" }).turns[0].reason).toBeUndefined();
    });

    it("empties the composer for every question that goes out", () => {
        const state = after({ type: "draft", text: "half a thought" }, { type: "send", key: "k1", text: "From the palette" });

        expect(state.draft).toBe("");
        expect(after({ type: "draft", text: "typed" }, { type: "send", key: "k1", text: "typed" }).draft).toBe("");
    });

    it("keeps a palette question that waits, and forgets it", () => {
        const waiting = after({ type: "queue", text: "Next?" });

        expect(waiting.queued).toBe("Next?");
        expect(reduceChat(waiting, { type: "queue", text: undefined }).queued).toBeUndefined();
        expect(reduceChat(waiting, { type: "clear" }).queued).toBeUndefined();
    });

    it("starts over with an empty chat", () => {
        expect(reduceChat(after(sent, started, { type: "draft", text: "more" }), { type: "clear" })).toBe(EMPTY_CHAT);
    });

    it("makes the atoms with a given state", () => {
        const store = createStore();
        const atoms = createChatAtoms({ turns: [], draft: "kept" });

        expect(store.get(atoms.draft)).toBe("kept");
    });
});
