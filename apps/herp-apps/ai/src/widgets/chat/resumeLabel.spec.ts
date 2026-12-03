import { describe, expect, it } from "@jest/globals";
import type { ILocalTurn } from "./chatState.js";
import { resumeLabel } from "./resumeLabel.js";

/**
 * @file Specs of the label the panel hands the palette for its row "Continue: …": the last question
 * of the conversation on one line, cut to 60 characters with an ellipsis, and nothing without turns.
 */

function turn(text: string): ILocalTurn {
    return { key: text, text, answer: "", reasoning: "", tools: [], status: "done", next: 0 };
}

describe("resumeLabel", () => {
    it("is the last question on one line", () => {
        expect(resumeLabel([turn("First?"), turn("  Why is\n order   4711 late? ")])).toBe("Why is order 4711 late?");
    });

    it("cuts a long question to 60 characters with an ellipsis", () => {
        const label = resumeLabel([turn("x".repeat(200))]);

        expect(label).toBe(`${"x".repeat(59)}…`);
    });

    it("is nothing without turns", () => {
        expect(resumeLabel([])).toBeNull();
        expect(resumeLabel([turn("   ")])).toBeNull();
    });
});
