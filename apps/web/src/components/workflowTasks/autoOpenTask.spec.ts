import type { IWorkflowTaskWire } from "herp-types";
import { describe, it, expect } from "vitest";
import { addedIds, appendCapped, pickAutoOpenTask, readIdList } from "./autoOpenTask";

/**
 * @file Unit tests of the pure desktop auto-open decisions: pickAutoOpenTask per openOn (fired
 * here or not, already opened, active dialog → queue) and the id list helpers.
 */

const JOB_HERE = "job-here";
const JOB_ELSEWHERE = "job-elsewhere";

function task(hid: string, overrides: Partial<IWorkflowTaskWire> = {}): IWorkflowTaskWire {
    return {
        _hid: `WorkflowTask.${hid}`,
        title: hid,
        assigneeRole: "Role.65f000000000000000000001",
        status: "open",
        jobId: JOB_HERE,
        nodeId: "n1",
        openOn: "triggerDevice",
        ...overrides,
    };
}

describe("pickAutoOpenTask", () => {
    it("opens a triggering-device task of a job fired in this tab", () => {
        const fresh = task("a");
        expect(pickAutoOpenTask([fresh], [JOB_HERE], [], undefined)).toEqual({ task: fresh, queue: false });
    });

    it("never opens a triggering-device task of a job fired elsewhere", () => {
        expect(pickAutoOpenTask([task("a", { jobId: JOB_ELSEWHERE })], [JOB_HERE], [], undefined)).toBeUndefined();
    });

    it("leaves all-devices tasks to the open event and never opens inbox tasks", () => {
        const tasks = [
            task("direct", { openOn: "allDevices" }),
            task("inbox", { openOn: "none" }),
            task("legacy", { openOn: undefined }),
        ];
        expect(pickAutoOpenTask(tasks, [JOB_HERE], [], undefined)).toBeUndefined();
    });

    it("opens each task at most once", () => {
        const fresh = task("a");
        expect(pickAutoOpenTask([fresh], [JOB_HERE], [String(fresh._hid)], undefined)).toBeUndefined();
    });

    it("skips tasks that are no longer open", () => {
        expect(pickAutoOpenTask([task("a", { status: "done" })], [JOB_HERE], [], undefined)).toBeUndefined();
    });

    it("queues behind an active dialog instead of replacing it", () => {
        const active = task("active", { jobId: JOB_ELSEWHERE });
        const fresh = task("b");
        expect(pickAutoOpenTask([active, fresh], [JOB_HERE], [], active)).toEqual({ task: fresh, queue: true });
    });

    it("does not pick the task the active dialog already shows", () => {
        const active = task("a");
        expect(pickAutoOpenTask([active], [JOB_HERE], [], active)).toBeUndefined();
    });

    it("takes the first match in list order", () => {
        const first = task("a");
        const second = task("b");
        expect(pickAutoOpenTask([first, second], [JOB_HERE], [], undefined)?.task).toBe(first);
    });
});

describe("id list helpers", () => {
    it("appendCapped adds newest last, moves duplicates and keeps the last entries", () => {
        expect(appendCapped(["a", "b"], "c", 5)).toEqual(["a", "b", "c"]);
        expect(appendCapped(["a", "b", "c"], "a", 5)).toEqual(["b", "c", "a"]);
        expect(appendCapped(["a", "b", "c"], "d", 3)).toEqual(["b", "c", "d"]);
    });

    it("readIdList keeps non-empty strings only and caps the list", () => {
        expect(readIdList(["a", "", 3, null, "b"], 5)).toEqual(["a", "b"]);
        expect(readIdList(["a", "b", "c"], 2)).toEqual(["b", "c"]);
        expect(readIdList({ a: 1 }, 5)).toEqual([]);
        expect(readIdList("a", 5)).toEqual([]);
    });

    it("addedIds lists ids new in the next list", () => {
        expect(addedIds(["a", "b"], ["b", "c", "d"])).toEqual(["c", "d"]);
        expect(addedIds(["a"], ["a"])).toEqual([]);
    });
});
