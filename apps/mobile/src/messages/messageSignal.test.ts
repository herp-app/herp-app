import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_MESSAGE_LENGTH, parseWorkflowMessageEvent } from "./messageSignal";

/**
 * @file Tests for parseWorkflowMessageEvent: valid signals, empty titles, refused sources, actions and
 * payloads, and clipping of long messages.
 */

function event(data: unknown, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        _hid: "EventLog.1",
        type: "eventLog",
        name: "workflowMessage",
        action: "message",
        source: ["workflowMessage", "User.abc"],
        payload: { content: "x", data },
        ...overrides,
    };
}

describe("parseWorkflowMessageEvent", () => {
    it("reads a valid signal", () => {
        assert.deepEqual(parseWorkflowMessageEvent(event({ recipient: "User.abc", message: "Saved", level: "success", title: "Order" })), {
            recipient: "User.abc",
            message: "Saved",
            level: "success",
            title: "Order",
        });
    });

    it("drops an empty title", () => {
        assert.deepEqual(parseWorkflowMessageEvent(event({ recipient: "Role.r", message: "Hi", level: "info", title: "  " })), {
            recipient: "Role.r",
            message: "Hi",
            level: "info",
        });
    });

    it("refuses other sources, actions and broken payloads", () => {
        assert.equal(parseWorkflowMessageEvent(event({ recipient: "U", message: "Hi", level: "info" }, { source: ["content", "x"] })), undefined);
        assert.equal(parseWorkflowMessageEvent(event({ recipient: "U", message: "Hi", level: "info" }, { action: "navigate" })), undefined);
        assert.equal(parseWorkflowMessageEvent(event({ recipient: "U", message: "Hi", level: "loud" })), undefined);
        assert.equal(parseWorkflowMessageEvent(event({ recipient: "", message: "Hi", level: "info" })), undefined);
        assert.equal(parseWorkflowMessageEvent(event({ recipient: "U", message: "   ", level: "info" })), undefined);
        assert.equal(parseWorkflowMessageEvent(event("text")), undefined);
        assert.equal(parseWorkflowMessageEvent(null), undefined);
        assert.equal(parseWorkflowMessageEvent([]), undefined);
    });

    it("clips very long messages", () => {
        const signal = parseWorkflowMessageEvent(event({ recipient: "U", message: "x".repeat(2_000), level: "warning" }));
        assert.equal(Array.from(signal!.message).length, MAX_MESSAGE_LENGTH);
        assert.ok(signal!.message.endsWith("…"));
    });
});
