import { describe, expect, it } from "@jest/globals";
import { MAX_TEXT_LENGTH, MAX_TURN_CHARACTERS } from "../../chat/turnInput.js";
import type { ILocalTurn, LocalTurnStatus } from "./chatState.js";
import { historyFor } from "./history.js";

/**
 * @file Specs of the history a follow-up sends: the questions and answer texts of the turns that
 * ended, oldest first, without tool lines or thinking. It is cut by size only, with the server's
 * limits: the oldest messages go first until the question and the rest fit, and the plan says how
 * many went.
 */

let count = 0;

/** A turn of the panel with its question and answer. */
function turn(text: string, answer: string, status: LocalTurnStatus = "done"): ILocalTurn {
    count += 1;
    return {
        key: `k${count}`,
        turnId: `t${count}`,
        text,
        answer,
        reasoning: "thoughts that never go back",
        tools: [{ callId: "c1", title: "Search customers", state: "done" }],
        status,
        next: 3,
    };
}

describe("historyFor", () => {

    it("sends the questions and answer texts of ended turns, oldest first", () => {
        const plan = historyFor([turn("First?", "One."), turn("Second?", "Two.", "stopped")], "Third?");

        expect(plan).toEqual({
            history: [
                { role: "user", text: "First?" },
                { role: "assistant", text: "One." },
                { role: "user", text: "Second?" },
                { role: "assistant", text: "Two." },
            ],
            dropped: 0,
        });
    });

    it("leaves out failed and running turns and empty answers", () => {
        const plan = historyFor([
            turn("Failed?", "", "error"),
            turn("Stopped early?", "", "stopped"),
            turn("Still running?", "Part", "running"),
        ], "Next?");

        expect(plan.history).toEqual([{ role: "user", text: "Stopped early?" }]);
        expect(plan.dropped).toBe(0);
    });

    it("drops the oldest messages until the question and the rest fit, and counts them", () => {
        const long = "x".repeat(25_000);
        const turns = [turn("Old?", long), turn("Middle?", long), turn("New?", long)];

        const plan = historyFor(turns, "Now?");

        const characters = "Now?".length + plan.history.reduce((sum, message) => sum + message.text.length, 0);
        expect(characters).toBeLessThanOrEqual(MAX_TURN_CHARACTERS);
        expect(plan.dropped).toBe(2);
        expect(plan.history[0]).toEqual({ role: "user", text: "Middle?" });
    });

    it("never starts with an answer: an answer whose question went goes too", () => {
        const turns = [turn("q".repeat(30_000), "short"), turn("Again?", "y".repeat(31_000))];

        const plan = historyFor(turns, "z".repeat(3_000));

        expect(plan.history[0]?.role).toBe("user");
        expect(plan.dropped).toBe(2);
    });

    it("counts a long answer as the server shortens it", () => {
        const plan = historyFor([turn("Long?", "a".repeat(MAX_TEXT_LENGTH + 10_000))], "b".repeat(MAX_TURN_CHARACTERS - MAX_TEXT_LENGTH - 10));

        expect(plan.dropped).toBe(0);
        expect(plan.history[1].text.length).toBeLessThanOrEqual(MAX_TEXT_LENGTH);
    });

    it("sends nothing for the first question", () => {
        expect(historyFor([], "Hi")).toEqual({ history: [], dropped: 0 });
    });
});
