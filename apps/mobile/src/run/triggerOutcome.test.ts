import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTriggerResponse, triggerOutcomeMessage } from "./triggerOutcome";

/**
 * @file Tests for parseTriggerResponse and triggerOutcomeMessage: started, dropped, 2xx without job id,
 * 403, server error messages and the unconfirmed start.
 */

describe("parseTriggerResponse", () => {
    it("starts with a job id", () => {
        assert.deepEqual(parseTriggerResponse(200, { jobId: "abc", dropped: false }), { kind: "started", jobId: "abc" });
    });

    it("reports a dropped run as already running", () => {
        const outcome = parseTriggerResponse(200, { dropped: true });
        assert.deepEqual(outcome, { kind: "dropped" });
        assert.equal(triggerOutcomeMessage(outcome), "Already running");
    });

    it("treats a 2xx without job id as a failure", () => {
        assert.equal(parseTriggerResponse(200, { dropped: false }).kind, "failed");
        assert.equal(parseTriggerResponse(204, undefined).kind, "failed");
    });

    it("maps 403 to not allowed", () => {
        const outcome = parseTriggerResponse(403, { message: "Forbidden" });
        assert.deepEqual(outcome, { kind: "notAllowed" });
        assert.equal(triggerOutcomeMessage(outcome), "Not allowed");
    });

    it("shows the server message of any other answer", () => {
        assert.deepEqual(parseTriggerResponse(500, { message: "Workflow X is disabled" }), { kind: "failed", message: "Workflow X is disabled" });
        assert.deepEqual(parseTriggerResponse(404, { error: "Not found" }), { kind: "failed", message: "Not found" });
        assert.deepEqual(parseTriggerResponse(502, "<html>"), { kind: "failed", message: "Start failed (502)" });
        assert.deepEqual(parseTriggerResponse(401, { message: " " }), { kind: "failed", message: "Start failed (401)" });
    });

    it("words the unconfirmed start", () => {
        assert.equal(triggerOutcomeMessage({ kind: "unconfirmed" }), "Could not confirm the start, check Open tasks");
        assert.equal(triggerOutcomeMessage({ kind: "started", jobId: "x" }), undefined);
    });
});
