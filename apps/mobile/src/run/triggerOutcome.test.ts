import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTriggerResponse, triggerOutcomeMessage, triggerOutcomeStaleCards } from "./triggerOutcome";

/**
 * @file Tests for parseTriggerResponse, triggerOutcomeMessage and triggerOutcomeStaleCards: started,
 * dropped, 2xx without job id, 403/400/404/409 with the card and the scanned-code wording, server
 * error messages, the unconfirmed start, and which outcomes reload the cards.
 */

describe("parseTriggerResponse", () => {
    it("starts with a job id", () => {
        assert.deepEqual(parseTriggerResponse(200, { jobId: "abc", dropped: false }), { kind: "started", jobId: "abc" });
    });

    it("reports a dropped run as already running", () => {
        const outcome = parseTriggerResponse(200, { dropped: true });
        assert.deepEqual(outcome, { kind: "dropped" });
        assert.equal(triggerOutcomeMessage(outcome), "Already running");
        assert.equal(triggerOutcomeMessage(outcome, "scan"), "Already running");
    });

    it("treats a 2xx without job id as a failure", () => {
        assert.equal(parseTriggerResponse(200, { dropped: false }).kind, "failed");
        assert.equal(parseTriggerResponse(204, undefined).kind, "failed");
    });

    it("maps 403 to not allowed", () => {
        const outcome = parseTriggerResponse(403, { message: "Forbidden" });
        assert.deepEqual(outcome, { kind: "notAllowed" });
        assert.equal(triggerOutcomeMessage(outcome), "Not allowed");
        assert.equal(triggerOutcomeMessage(outcome, "scan"), "You may not use this code");
    });

    it("maps 400 to an invalid payload", () => {
        const outcome = parseTriggerResponse(400, { message: "data.qty must be a number" });
        assert.deepEqual(outcome, { kind: "invalid", message: "data.qty must be a number" });
        assert.equal(triggerOutcomeMessage(outcome, "scan"), "This code's content is not valid");
        assert.equal(triggerOutcomeMessage(outcome, "mobile"), "data.qty must be a number");
    });

    it("maps 404 to an unknown workflow or trigger", () => {
        const outcome = parseTriggerResponse(404, { error: "Not found" });
        assert.deepEqual(outcome, { kind: "notFound", message: "Not found" });
        assert.equal(triggerOutcomeMessage(outcome, "scan"), "This code doesn't belong to this server");
        assert.equal(triggerOutcomeMessage(outcome), "Not found");
        assert.deepEqual(parseTriggerResponse(404, undefined), { kind: "notFound", message: "Start failed (404)" });
    });

    it("maps 409 to a switched-off workflow", () => {
        const outcome = parseTriggerResponse(409, { message: "Workflow \"X\" is disabled" });
        assert.deepEqual(outcome, { kind: "disabled" });
        assert.equal(triggerOutcomeMessage(outcome, "scan"), "This workflow is switched off");
        assert.equal(triggerOutcomeMessage(outcome, "mobile"), "This workflow is switched off");
    });

    it("shows the server message of any other answer", () => {
        assert.deepEqual(parseTriggerResponse(500, { message: "Boom" }), { kind: "failed", message: "Boom" });
        assert.deepEqual(parseTriggerResponse(502, "<html>"), { kind: "failed", message: "Start failed (502)" });
        assert.deepEqual(parseTriggerResponse(401, { message: " " }), { kind: "failed", message: "Start failed (401)" });
        assert.equal(triggerOutcomeMessage({ kind: "failed", message: "Boom" }, "scan"), "Boom");
    });

    it("words the unconfirmed start", () => {
        assert.equal(triggerOutcomeMessage({ kind: "unconfirmed" }), "Could not confirm the start, check Open tasks");
        assert.equal(triggerOutcomeMessage({ kind: "started", jobId: "x" }), undefined);
    });
});

describe("triggerOutcomeStaleCards", () => {
    it("reloads the cards when the permission, the workflow or its trigger may have changed", () => {
        assert.equal(triggerOutcomeStaleCards({ kind: "notAllowed" }), true);
        assert.equal(triggerOutcomeStaleCards({ kind: "notFound", message: "x" }), true);
        assert.equal(triggerOutcomeStaleCards({ kind: "disabled" }), true);
        assert.equal(triggerOutcomeStaleCards({ kind: "failed", message: "x" }), true);
    });

    it("keeps the cards for a started, dropped, invalid or unconfirmed start", () => {
        assert.equal(triggerOutcomeStaleCards({ kind: "started", jobId: "x" }), false);
        assert.equal(triggerOutcomeStaleCards({ kind: "dropped" }), false);
        assert.equal(triggerOutcomeStaleCards({ kind: "invalid", message: "x" }), false);
        assert.equal(triggerOutcomeStaleCards({ kind: "unconfirmed" }), false);
    });
});
