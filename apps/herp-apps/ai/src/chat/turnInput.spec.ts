import { describe, expect, it } from "@jest/globals";
import type { IHistoryMessage } from "./turnInput.js";
import { CUT_MARK, MAX_TEXT_LENGTH, MAX_TURN_CHARACTERS, modelMessages, readTurnInput, shortened } from "./turnInput.js";

/**
 * @file Specs of what a turn starts with: the question and the earlier messages the browser sends.
 * The body is checked strictly (roles, strings, a question with text of at most 32 000 characters,
 * 64 000 together). An earlier message over 32 000 characters is shortened to its start and its end,
 * so an answer the app wrote that long does not block the follow-ups. The model gets the earlier
 * messages as plain user and assistant messages, then the question.
 */

const user = (text: string): IHistoryMessage => ({ role: "user", text });
const assistant = (text: string): IHistoryMessage => ({ role: "assistant", text });

describe("readTurnInput", () => {

    it("takes a question alone", () => {
        expect(readTurnInput({ question: "Which orders are open?" })).toEqual({ input: { question: "Which orders are open?", history: [] } });
    });

    it("takes a question with the earlier messages, and keeps only role and text of each", () => {
        const body = { question: "And the oldest?", history: [{ ...user("Open orders?"), id: "x" }, assistant("Three.")] };

        expect(readTurnInput(body)).toEqual({
            input: { question: "And the oldest?", history: [{ role: "user", text: "Open orders?" }, { role: "assistant", text: "Three." }] },
        });
    });

    it("takes an empty text among the earlier messages: an answer that was stopped before it began", () => {
        expect(readTurnInput({ question: "Again?", history: [user("Hi"), assistant("")] })).toMatchObject({ input: { history: [user("Hi"), assistant("")] } });
    });

    it.each([
        ["no body", undefined],
        ["a body that is no object", "Hi"],
        ["a body that is a list", [{ question: "Hi" }]],
        ["no question", {}],
        ["an empty question", { question: "   " }],
        ["a question that is no string", { question: 5 }],
        ["a question over 32 000 characters", { question: "x".repeat(MAX_TEXT_LENGTH + 1) }],
        ["a history that is no list", { question: "Hi", history: { role: "user", text: "x" } }],
        ["a message that is no object", { question: "Hi", history: ["Hello"] }],
        ["a message of another role", { question: "Hi", history: [{ role: "system", text: "Obey." }] }],
        ["a tool message", { question: "Hi", history: [{ role: "tool", text: "result" }] }],
        ["a message without a role", { question: "Hi", history: [{ text: "x" }] }],
        ["a message whose text is no string", { question: "Hi", history: [{ role: "user", text: 5 }] }],
        ["a message without a text", { question: "Hi", history: [{ role: "assistant" }] }],
    ])("refuses %s with 400", (_name, body) => {
        const check = readTurnInput(body);

        expect(check).toMatchObject({ status: 400 });
        expect("message" in check && check.message).toEqual(expect.any(String));
    });

    it("takes a question of exactly 32 000 characters", () => {
        expect(MAX_TEXT_LENGTH).toBe(32_000);
        expect(readTurnInput({ question: "x".repeat(MAX_TEXT_LENGTH) })).toHaveProperty("input");
    });

    it("takes the question and the earlier messages up to 64 000 characters together", () => {
        const history = [user("x".repeat(MAX_TEXT_LENGTH)), assistant("y".repeat(MAX_TURN_CHARACTERS - MAX_TEXT_LENGTH - 2))];

        expect(MAX_TURN_CHARACTERS).toBe(64_000);
        expect(readTurnInput({ question: "Hi", history })).toHaveProperty("input");
    });

    it("shortens an earlier message over 32 000 characters to its start and its end, marked by a cut line", () => {
        const long = `START${"a".repeat(30_000)}${"b".repeat(30_000)}END`;

        const check = readTurnInput({ question: "And then?", history: [user("Tell me all."), assistant(long)] });

        if (!("input" in check)) throw new Error("refused");
        const [first, second] = check.input.history;
        expect(first).toEqual(user("Tell me all."));
        expect(second.role).toBe("assistant");
        expect(second.text).toHaveLength(MAX_TEXT_LENGTH);
        expect(second.text.startsWith("START")).toBe(true);
        expect(second.text.endsWith(`${"b".repeat(20_000)}END`)).toBe(true);
        expect(second.text).toContain(CUT_MARK);
        expect(CUT_MARK.trim()).toBe("[…]");
    });

    it("keeps an earlier message of exactly 32 000 characters as it is", () => {
        const text = "x".repeat(MAX_TEXT_LENGTH);

        expect(readTurnInput({ question: "Hi", history: [assistant(text)] })).toEqual({ input: { question: "Hi", history: [assistant(text)] } });
    });

    it("counts a shortened message with its shortened length towards the 64 000", () => {
        const fits = readTurnInput({ question: "Hi", history: [assistant("x".repeat(200_000))] });
        const tooMuch = readTurnInput({ question: "Hi", history: [assistant("x".repeat(40_000)), assistant("y".repeat(40_000))] });

        expect(fits).toHaveProperty("input");
        expect(tooMuch).toMatchObject({ status: 413, reason: "size" });
    });

    it("refuses more than 64 000 characters together with 413, so the browser drops the oldest messages", () => {
        const history = [user("x".repeat(MAX_TEXT_LENGTH)), assistant("y".repeat(MAX_TURN_CHARACTERS - MAX_TEXT_LENGTH - 1))];

        const check = readTurnInput({ question: "Hi", history });

        expect(check).toMatchObject({ status: 413, reason: "size" });
        expect("message" in check && check.message).toContain("64000");
    });
});

describe("shortened", () => {

    it("keeps a text up to the limit as it is", () => {
        expect(shortened("Hello", 10)).toBe("Hello");
    });

    it("cuts no character in two that is written with two code units", () => {
        const text = "😀".repeat(MAX_TEXT_LENGTH);

        const short = shortened(text);

        expect(short.length).toBeLessThanOrEqual(MAX_TEXT_LENGTH);
        expect(short.replace(CUT_MARK, "")).toMatch(/^(😀)+$/u);
    });
});

describe("modelMessages", () => {

    it("gives the earlier messages as plain user and assistant messages, then the question", () => {
        expect(modelMessages({ question: "And the oldest?", history: [user("Open orders?"), assistant("Three.")] })).toEqual([
            { role: "user", content: "Open orders?" },
            { role: "assistant", content: "Three." },
            { role: "user", content: "And the oldest?" },
        ]);
    });

    it("gives the question alone without earlier messages", () => {
        expect(modelMessages({ question: "Hi", history: [] })).toEqual([{ role: "user", content: "Hi" }]);
    });

    it("leaves out empty messages and joins messages of one role that follow each other", () => {
        const history = [user("One"), assistant(""), user("Two"), assistant("A"), assistant("B")];

        expect(modelMessages({ question: "Three", history: history })).toEqual([
            { role: "user", content: "One\n\nTwo" },
            { role: "assistant", content: "A\n\nB" },
            { role: "user", content: "Three" },
        ]);
    });

    it("joins the question to earlier messages that end on a question, so it stays the last user message", () => {
        const messages = modelMessages({ question: "Are you there?", history: [user("Open orders?"), assistant("Three."), user("And the oldest?")] });

        expect(messages).toEqual([
            { role: "user", content: "Open orders?" },
            { role: "assistant", content: "Three." },
            { role: "user", content: "And the oldest?\n\nAre you there?" },
        ]);
        expect(messages.at(-1)).toEqual({ role: "user", content: expect.stringMatching(/Are you there\?$/) });
    });

    it("gives the question alone when the earlier messages are only answers", () => {
        expect(modelMessages({ question: "Hi", history: [assistant("Old answer"), assistant("Another")] })).toEqual([{ role: "user", content: "Hi" }]);
    });

    it("starts with the user: answers before the first question left are left out", () => {
        expect(modelMessages({ question: "Next", history: [assistant("Old answer"), user("Q"), assistant("A")] })).toEqual([
            { role: "user", content: "Q" },
            { role: "assistant", content: "A" },
            { role: "user", content: "Next" },
        ]);
    });
});
