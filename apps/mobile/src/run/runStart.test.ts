import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCAN_STARTING_KEY, cardRunStart, scanRunStart, triggerRequestBody, triggerRequestPath } from "./runStart";

/**
 * @file Tests for runStart: the trigger request of a card (mobile source, key only when set) and of
 * a scanned herp code (scan source, its key and payload as `data`, an empty payload left out), and
 * the encoded request path.
 */

const WORKFLOW = "Workflow.0123456789abcdef01234567";

describe("cardRunStart", () => {
    it("starts a keyed card as a mobile trigger", () => {
        const start = cardRunStart({ workflow: WORKFLOW, trigger: "receive" });
        assert.deepEqual(start, { workflow: WORKFLOW, trigger: "receive", source: "mobile", startingKey: `${WORKFLOW}#receive` });
        assert.deepEqual(triggerRequestBody(start), { source: "mobile", trigger: "receive" });
    });

    it("leaves the key out for a keyless card", () => {
        const start = cardRunStart({ workflow: WORKFLOW });
        assert.deepEqual(triggerRequestBody(start), { source: "mobile" });
        assert.equal(start.startingKey, `${WORKFLOW}#`);
    });
});

describe("scanRunStart", () => {
    it("sends the scan source, the code's key and its payload", () => {
        const start = scanRunStart({ workflow: WORKFLOW, key: "pick", data: { order: "Content__orders__order.0123456789abcdef01234567", tags: ["a", "b"], urgent: true } });
        assert.equal(start.startingKey, SCAN_STARTING_KEY);
        assert.deepEqual(triggerRequestBody(start), {
            source: "scan",
            trigger: "pick",
            data: { order: "Content__orders__order.0123456789abcdef01234567", tags: ["a", "b"], urgent: true },
        });
    });

    it("leaves an empty payload out", () => {
        assert.deepEqual(triggerRequestBody(scanRunStart({ workflow: WORKFLOW, key: "pick", data: {} })), { source: "scan", trigger: "pick" });
    });
});

describe("triggerRequestPath", () => {
    it("encodes the workflow hid", () => {
        assert.equal(triggerRequestPath({ workflow: WORKFLOW }), `/workflows/${WORKFLOW}/trigger`);
        assert.equal(triggerRequestPath({ workflow: "a/b" }), "/workflows/a%2Fb/trigger");
    });
});
