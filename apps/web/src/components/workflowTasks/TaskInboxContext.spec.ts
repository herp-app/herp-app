import type { IWorkflowTaskWire } from "herp-types";
import type { IFiredJobsStorage } from "./TaskInboxContext";
import { describe, it, expect, vi, afterEach } from "vitest";
import { createStore } from "jotai";
import {
    FIRED_WORKFLOW_JOBS_LIMIT,
    activeWorkflowTaskAtom,
    autoOpenScopedWorkflowTasksAtom,
    autoOpenWorkflowTaskAtom,
    createFiredJobsAtoms,
    openNextPendingWorkflowTaskAtom,
    pendingAutoOpenWorkflowTasksAtom,
    registerFiredWorkflowJobAtom,
    sessionFiredJobsStorage,
    workflowTasksAtom,
} from "./TaskInboxContext";

/**
 * @file Unit tests of the inbox atoms: the per-tab fired-jobs list (sessionStorage round trip,
 * cap, tolerance of a throwing storage, a fresh store per session reset, reset on a user switch,
 * tab ownership against duplicated tabs) and the auto-open atoms (open, queue behind an active
 * dialog, at most once, every task of a job scope, dequeue after the dialog closed).
 */

const KEY = "test:firedJobs";

function memoryStorage(initial: string[] = []): IFiredJobsStorage & { written: string[][] } {
    const written: string[][] = [];
    return {
        written,
        read: () => [...initial],
        write: (jobIds) => { written.push(jobIds); },
    };
}

function task(hid: string, jobId = "job"): IWorkflowTaskWire {
    return {
        _hid: `WorkflowTask.${hid}`,
        title: hid,
        assigneeRole: "Role.65f000000000000000000001",
        status: "open",
        jobId,
        nodeId: "n1",
        openOn: "triggerDevice",
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
});

describe("fired jobs", () => {
    it("starts from the stored list and writes every registration through", () => {
        const storage = memoryStorage(["job-1"]);
        const { list, register } = createFiredJobsAtoms(storage);
        const store = createStore();
        expect(store.get(list)).toEqual(["job-1"]);
        store.set(register, "job-2");
        expect(store.get(list)).toEqual(["job-1", "job-2"]);
        expect(storage.written).toEqual([["job-1", "job-2"]]);
    });

    it("keeps the newest entries only and ignores empty ids", () => {
        const { list, register } = createFiredJobsAtoms(memoryStorage());
        const store = createStore();
        for (let index = 0; index < FIRED_WORKFLOW_JOBS_LIMIT + 5; index++) store.set(register, `job-${index}`);
        store.set(register, "");
        const jobs = store.get(list);
        expect(jobs).toHaveLength(FIRED_WORKFLOW_JOBS_LIMIT);
        expect(jobs[0]).toBe("job-5");
        expect(jobs[jobs.length - 1]).toBe(`job-${FIRED_WORKFLOW_JOBS_LIMIT + 4}`);
    });

    it("round-trips through sessionStorage (survives a reload of the tab)", () => {
        const page = new EventTarget();
        const first = createFiredJobsAtoms(sessionFiredJobsStorage(KEY, page));
        createStore().set(first.register, "job-1");
        // A reload: the old document releases the list on pagehide, the new one claims it.
        page.dispatchEvent(new Event("pagehide"));
        const reloaded = createFiredJobsAtoms(sessionFiredJobsStorage(KEY, new EventTarget()));
        expect(createStore().get(reloaded.list)).toEqual(["job-1"]);
    });

    it("a duplicated tab does not take over the jobs of the live original", () => {
        const original = sessionFiredJobsStorage(KEY, new EventTarget());
        original.write(["job-1"]);
        // The copy's document starts with the same sessionStorage but its own id.
        expect(sessionFiredJobsStorage(KEY, new EventTarget()).read()).toEqual([]);
    });

    it("claims the list again when the page returns from the back/forward cache", () => {
        const page = new EventTarget();
        const original = sessionFiredJobsStorage(KEY, page);
        original.write(["job-1"]);
        page.dispatchEvent(new Event("pagehide"));
        page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
        expect(original.read()).toEqual(["job-1"]);
        expect(sessionFiredJobsStorage(KEY, new EventTarget()).read()).toEqual([]);
    });

    it("a fresh store (session reset) starts from the current stored list", () => {
        const { list, register } = createFiredJobsAtoms(sessionFiredJobsStorage(KEY, new EventTarget()));
        const before = createStore();
        expect(before.get(list)).toEqual([]);
        before.set(register, "job-1");
        expect(createStore().get(list)).toEqual(["job-1"]);
    });

    it("reset empties the list and the storage (user switch)", () => {
        const storage = sessionFiredJobsStorage(KEY, new EventTarget());
        const { list, register, reset } = createFiredJobsAtoms(storage);
        const store = createStore();
        store.set(register, "job-1");
        store.set(reset);
        expect(store.get(list)).toEqual([]);
        expect(storage.read()).toEqual([]);
    });

    it("reads a corrupt stored value as an empty list", () => {
        window.sessionStorage.setItem(KEY, "{not json");
        expect(sessionFiredJobsStorage(KEY).read()).toEqual([]);
        window.sessionStorage.setItem(KEY, JSON.stringify(["job-1", 7, ""]));
        expect(sessionFiredJobsStorage(KEY).read()).toEqual(["job-1"]);
    });

    it("keeps working in memory when the storage throws", () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
        const { list, register } = createFiredJobsAtoms(sessionFiredJobsStorage(KEY));
        const store = createStore();
        expect(store.get(list)).toEqual([]);
        expect(() => store.set(register, "job-1")).not.toThrow();
        expect(store.get(list)).toEqual(["job-1"]);
    });
});

describe("auto-open atoms", () => {
    it("opens a task when no dialog is active, and only once", () => {
        const store = createStore();
        const fresh = task("a");
        expect(store.set(autoOpenWorkflowTaskAtom, fresh)).toBe(true);
        expect(store.get(activeWorkflowTaskAtom)).toBe(fresh);
        store.set(activeWorkflowTaskAtom, undefined);
        expect(store.set(autoOpenWorkflowTaskAtom, fresh)).toBe(false);
        expect(store.get(activeWorkflowTaskAtom)).toBeUndefined();
    });

    it("queues behind an active dialog and opens after it closed", () => {
        const store = createStore();
        const active = task("active");
        const queued = task("queued");
        store.set(workflowTasksAtom, [active, queued]);
        store.set(activeWorkflowTaskAtom, active);
        store.set(autoOpenWorkflowTaskAtom, queued);
        expect(store.get(activeWorkflowTaskAtom)).toBe(active);
        expect(store.get(pendingAutoOpenWorkflowTasksAtom)).toEqual([String(queued._hid)]);

        store.set(openNextPendingWorkflowTaskAtom);
        expect(store.get(activeWorkflowTaskAtom)).toBe(active);

        store.set(activeWorkflowTaskAtom, undefined);
        store.set(openNextPendingWorkflowTaskAtom);
        expect(store.get(activeWorkflowTaskAtom)).toBe(queued);
        expect(store.get(pendingAutoOpenWorkflowTasksAtom)).toEqual([]);
    });

    it("drops queued tasks that left the inbox meanwhile", () => {
        const store = createStore();
        const active = task("active");
        const gone = task("gone");
        const next = task("next");
        store.set(activeWorkflowTaskAtom, active);
        store.set(autoOpenWorkflowTaskAtom, gone);
        store.set(autoOpenWorkflowTaskAtom, next);
        store.set(workflowTasksAtom, [next]);
        store.set(activeWorkflowTaskAtom, undefined);
        store.set(openNextPendingWorkflowTaskAtom);
        expect(store.get(activeWorkflowTaskAtom)).toBe(next);
        expect(store.get(pendingAutoOpenWorkflowTasksAtom)).toEqual([]);
    });

    it("opens every triggering-device task of a newly registered job: the first opens, the rest queue", () => {
        const store = createStore();
        const first = task("first", "job-x");
        const second = task("second", "job-x");
        const foreign = task("foreign", "job-y");
        store.set(workflowTasksAtom, [first, second, foreign]);
        store.set(registerFiredWorkflowJobAtom, "job-x");
        store.set(autoOpenScopedWorkflowTasksAtom, { jobIds: ["job-x"] });
        expect(store.get(activeWorkflowTaskAtom)).toBe(first);
        expect(store.get(pendingAutoOpenWorkflowTasksAtom)).toEqual([String(second._hid)]);
        // A second pass takes nothing again.
        store.set(autoOpenScopedWorkflowTasksAtom, { jobIds: ["job-x"] });
        expect(store.get(pendingAutoOpenWorkflowTasksAtom)).toEqual([String(second._hid)]);
    });

    it("a task scope opens only the named task", () => {
        const store = createStore();
        const named = task("named", "job-z");
        const other = task("other", "job-z");
        store.set(workflowTasksAtom, [other, named]);
        store.set(registerFiredWorkflowJobAtom, "job-z");
        store.set(autoOpenScopedWorkflowTasksAtom, { taskHid: String(named._hid) });
        expect(store.get(activeWorkflowTaskAtom)).toBe(named);
        expect(store.get(pendingAutoOpenWorkflowTasksAtom)).toEqual([]);
    });
});
