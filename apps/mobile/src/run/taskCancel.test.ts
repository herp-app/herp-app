import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IWorkflowTaskWire } from "herp-types";
import { HttpError, OfflineError } from "../session/sessionClient";
import { taskCancelFailureText, taskCancelPath, taskIsCancellable } from "./taskCancel";

/**
 * @file Tests for taskCancel: which Open tasks rows offer the swipe to cancel, the cancel route of a
 * task, and the text the phone shows when the cancel fails.
 */

const TASK = "Content__system__workflowTasks.aaaaaaaaaaaaaaaaaaaaaaaa";

function task(overrides: Partial<IWorkflowTaskWire> = {}): IWorkflowTaskWire {
    return { _hid: TASK, title: "Take photos", assigneeRole: "Content__system__roles.r", status: "open", jobId: "job-1", nodeId: "n4", ...overrides };
}

describe("taskIsCancellable", () => {
    it("offers the cancel only for an open task its workflow marks cancellable", () => {
        assert.equal(taskIsCancellable(task({ cancellable: true })), true);
        assert.equal(taskIsCancellable(task()), false);
        assert.equal(taskIsCancellable(task({ cancellable: false })), false);
        assert.equal(taskIsCancellable(task({ cancellable: true, status: "done" })), false);
    });
});

describe("taskCancelPath", () => {
    it("is the task's cancel route with the hid encoded", () => {
        assert.equal(taskCancelPath(TASK), "/workflows/tasks/Content__system__workflowTasks.aaaaaaaaaaaaaaaaaaaaaaaa/cancel");
        assert.equal(taskCancelPath("a/b"), "/workflows/tasks/a%2Fb/cancel");
    });
});

describe("taskCancelFailureText", () => {
    it("says why the cancel failed", () => {
        assert.equal(taskCancelFailureText(new HttpError(403, "You don't have the permission")), "This task cannot be cancelled");
        assert.equal(taskCancelFailureText(new HttpError(404, "not found")), "The task is gone");
        assert.equal(taskCancelFailureText(new HttpError(409, "The task is no longer open (status: done)")), "The task is no longer open (status: done)");
        assert.equal(taskCancelFailureText(new OfflineError("offline")), "Server not reachable");
        assert.equal(taskCancelFailureText(new Error("boom")), "Could not cancel the task");
    });
});
