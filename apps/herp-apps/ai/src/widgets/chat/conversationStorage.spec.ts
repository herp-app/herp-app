import { describe, expect, it, jest } from "@jest/globals";
import type { IChatState, ILocalTurn } from "./chatState.js";
import { EMPTY_CHAT } from "./chatState.js";
import type { IConversationStorage } from "./conversationStorage.js";
import { CONVERSATION_KEY, clearConversation, createSaver, loadConversation, saveConversation } from "./conversationStorage.js";

/**
 * @file Specs of the panel's conversation in the browser tab: it is written to and read from the
 * tab's sessionStorage, without the model's thinking. What is read back is checked, so a broken or
 * foreign value gives an empty chat. A question whose start never came back goes back into the
 * composer. A blocked storage never breaks the panel. Writes are bundled while an answer streams.
 */

/** A sessionStorage in memory. */
function memory(initial: Record<string, string> = {}): IConversationStorage & { values: Record<string, string> } {
    const values = { ...initial };
    return {
        values,
        getItem: (key) => (key in values ? values[key] : null),
        setItem: (key, value) => { values[key] = value; },
        removeItem: (key) => { delete values[key]; },
    };
}

/** A storage that throws on every call, as a blocked one does. */
const blocked: IConversationStorage = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); },
    removeItem: () => { throw new Error("blocked"); },
};

const done: ILocalTurn = {
    key: "k1",
    turnId: "0b0e7c5e-3f0a-4c0e-9d57-0d6c1f1f2a10",
    text: "Who is ACME?",
    answer: "A customer.",
    reasoning: "Let me think.",
    tools: [{ callId: "c1", title: "Search customers", state: "done" }],
    status: "done",
    next: 4,
};

describe("saveConversation and loadConversation", () => {

    it("keep the turns and the draft, without the thinking", () => {
        const storage = memory();
        const state: IChatState = { turns: [done], draft: "And who" };

        saveConversation(storage, state);

        expect(storage.values[CONVERSATION_KEY]).not.toContain("Let me think.");
        expect(loadConversation(storage)).toEqual({ turns: [{ ...done, reasoning: "" }], draft: "And who" });
    });

    it("keep a running turn with its offset, the reason of a failure and the dropped messages", () => {
        const storage = memory();
        const running: ILocalTurn = { ...done, key: "k2", status: "running", answer: "Part", next: 2, dropped: 2 };
        const failed: ILocalTurn = { ...done, key: "k3", turnId: undefined, status: "error", error: "No provider.", reason: "provider" };

        saveConversation(storage, { turns: [failed, running], draft: "" });

        expect(loadConversation(storage).turns).toEqual([{ ...failed, reasoning: "" }, { ...running, reasoning: "" }]);
    });

    it("keep a palette question that waits for the running answer", () => {
        const storage = memory();

        saveConversation(storage, { turns: [done], draft: "", queued: "Next?" });

        expect(loadConversation(storage)).toEqual({ turns: [{ ...done, reasoning: "" }], draft: "", queued: "Next?" });
    });

    it("put the question of a start that never came back into the composer", () => {
        const storage = memory();
        const starting: ILocalTurn = { key: "k2", text: "Lost question", answer: "", reasoning: "", tools: [], status: "starting", next: 0 };

        saveConversation(storage, { turns: [done, starting], draft: "" });

        expect(loadConversation(storage)).toEqual({ turns: [{ ...done, reasoning: "" }], draft: "Lost question" });
    });

    it("give an empty chat for nothing stored, a broken value or a foreign shape", () => {
        expect(loadConversation(memory())).toEqual(EMPTY_CHAT);
        expect(loadConversation(memory({ [CONVERSATION_KEY]: "{not json" }))).toEqual(EMPTY_CHAT);
        expect(loadConversation(memory({ [CONVERSATION_KEY]: JSON.stringify({ version: 99, turns: [done] }) }))).toEqual(EMPTY_CHAT);
        expect(loadConversation(memory({ [CONVERSATION_KEY]: JSON.stringify({ version: 1, turns: "x" }) }))).toEqual(EMPTY_CHAT);
        expect(loadConversation(undefined)).toEqual(EMPTY_CHAT);
    });

    it("drop a stored turn that is not one", () => {
        const storage = memory({ [CONVERSATION_KEY]: JSON.stringify({ version: 1, draft: 5, turns: [{ key: "k1" }, { ...done, status: "weird" }, done] }) });

        expect(loadConversation(storage)).toEqual({ turns: [{ ...done, reasoning: "" }], draft: "" });
    });

    it("never throw on a blocked storage", () => {
        expect(() => saveConversation(blocked, { turns: [done], draft: "" })).not.toThrow();
        expect(loadConversation(blocked)).toEqual(EMPTY_CHAT);
        expect(() => clearConversation(blocked)).not.toThrow();
    });
});

describe("clearConversation", () => {

    it("removes the stored conversation", () => {
        const storage = memory();
        saveConversation(storage, { turns: [done], draft: "" });

        clearConversation(storage);

        expect(storage.values).toEqual({});
    });
});

describe("createSaver", () => {

    it("writes the newest state once after the delay", () => {
        jest.useFakeTimers();
        try {
            const written: string[] = [];
            const saver = createSaver((state) => written.push(state.draft), 300);

            saver.save({ turns: [], draft: "a" });
            saver.save({ turns: [], draft: "ab" });
            expect(written).toEqual([]);
            jest.advanceTimersByTime(300);

            expect(written).toEqual(["ab"]);
        } finally {
            jest.useRealTimers();
        }
    });

    it("writes at once on flush, and nothing after cancel", () => {
        jest.useFakeTimers();
        try {
            const written: string[] = [];
            const saver = createSaver((state) => written.push(state.draft), 300);

            saver.save({ turns: [], draft: "a" });
            saver.flush();
            saver.flush();
            saver.save({ turns: [], draft: "b" });
            saver.cancel();
            jest.advanceTimersByTime(1000);

            expect(written).toEqual(["a"]);
        } finally {
            jest.useRealTimers();
        }
    });
});
