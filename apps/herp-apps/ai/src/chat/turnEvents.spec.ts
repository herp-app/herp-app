import { describe, expect, it } from "@jest/globals";
import type { IStreamPart } from "./turnEvents.js";
import { errorText, turnEventOf } from "./turnEvents.js";

/**
 * @file Specs of the mapping from the AI SDK's stream parts to the turn events a chat client reads:
 * text, reasoning, tool lines with the task title and no data, errors as a short text, and the parts
 * that make no event.
 */

const titleOf = (name: string) => (name === "findCustomer" ? "Find a customer" : name);
const event = (part: IStreamPart) => turnEventOf(part, titleOf);

describe("turnEventOf", () => {

    it("maps a text delta", () => {
        expect(event({ type: "text-delta", id: "1", text: "Hel" })).toEqual({ type: "text", text: "Hel" });
    });

    it("maps a reasoning delta", () => {
        expect(event({ type: "reasoning-delta", id: "1", text: "hm" })).toEqual({ type: "reasoning", text: "hm" });
    });

    it("drops an empty delta", () => {
        expect(event({ type: "text-delta", id: "1", text: "" })).toBeUndefined();
        expect(event({ type: "reasoning-delta", id: "1", text: "" })).toBeUndefined();
    });

    it("maps a tool call to a running tool line with the task title", () => {
        expect(event({ type: "tool-call", toolCallId: "c-1", toolName: "findCustomer", input: { customerNumber: "4711" } }))
            .toEqual({ type: "tool", callId: "c-1", title: "Find a customer", state: "running" });
    });

    it("maps a tool result and a tool error to the line's end, without the result", () => {
        expect(event({ type: "tool-result", toolCallId: "c-1", toolName: "findCustomer", output: "secret data" }))
            .toEqual({ type: "tool", callId: "c-1", title: "Find a customer", state: "done" });
        expect(event({ type: "tool-error", toolCallId: "c-1", toolName: "findCustomer", error: new Error("no right") }))
            .toEqual({ type: "tool", callId: "c-1", title: "Find a customer", state: "error" });
    });

    it("uses the tool name when the tool has no title", () => {
        expect(event({ type: "tool-call", toolCallId: "c-2", toolName: "other" }))
            .toEqual({ type: "tool", callId: "c-2", title: "other", state: "running" });
    });

    it("maps an error part to a short text", () => {
        expect(event({ type: "error", error: new Error("model is gone") })).toEqual({ type: "error", message: "model is gone" });
    });

    it("makes no event of the other parts", () => {
        for (const type of ["start", "start-step", "finish-step", "finish", "abort", "text-start", "text-end", "tool-input-delta", "raw"]) {
            expect(event({ type })).toBeUndefined();
        }
    });
});

describe("errorText", () => {

    it("takes the message of an error and the text of anything else", () => {
        expect(errorText(new Error("boom"))).toBe("boom");
        expect(errorText("plain")).toBe("plain");
        expect(errorText(undefined)).toBe("Unknown error");
    });

    it("cuts a long message at 300 characters", () => {
        const text = errorText(new Error("x".repeat(500)));
        expect(text).toHaveLength(300);
        expect(text.endsWith("…")).toBe(true);
    });

    it("never passes on what an axios error holds besides its status", () => {
        const refused = Object.assign(new Error("Request failed with status code 403"), {
            isAxiosError: true,
            config: { headers: { "x-herp-user-token": "made-up-token" } },
            response: { status: 403, data: { reason: "no-right" } },
        });
        expect(errorText(refused)).toBe("herp answered HTTP 403.");
    });
});
