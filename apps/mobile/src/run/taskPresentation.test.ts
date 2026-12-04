import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IWorkflowTaskWire } from "herp-types";
import { NATIVE_TASK_RENDERERS, openTaskIcon, openedTaskView, takeOverJob, taskPresentation } from "./taskPresentation";
import { FIRED_JOBS_CAPACITY, createIdRing } from "./idRing";
import { mayAutoOpen, mayOpenInSlot, parseWorkflowTaskEvent, taskToOpenForSignal, type ITaskEventContext } from "./taskEvents";

/**
 * @file Tests for taskPresentation (inboxOnly | page | scanner | camera | documentScanner per
 * openOn, firedHere, the presentation hint, the file intake and the kind; the Open tasks row icon)
 * and taskEvents (parsing `/events/workflowTask`, the task the phone opens for a signal and whether
 * it may open over what is on screen), and that a task opened from Open tasks takes its job over
 * to this phone, so the job's next steps open here.
 */

const TASK = "Content__system__workflowTasks.aaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "Content__system__workflowTasks.bbbbbbbbbbbbbbbbbbbbbbbb";
const ROLE = "Content__system__roles.cccccccccccccccccccccccc";
const INTAKE = { minFiles: 1, maxFiles: 5, maxBytes: 10_000_000, contentTypes: ["image/jpeg", "image/png", "image/webp"] };
const PDF_INTAKE = { minFiles: 1, maxFiles: 1, maxBytes: 20 * 1024 * 1024, contentTypes: ["application/pdf"] };

function task(overrides: Partial<IWorkflowTaskWire> = {}): IWorkflowTaskWire {
    return { _hid: TASK, title: "Approve", assigneeRole: ROLE, status: "open", jobId: "job-1", nodeId: "ask", ...overrides };
}

describe("taskPresentation", () => {
    it("opens a triggering-device task only where its job was fired", () => {
        assert.deepEqual(taskPresentation(task({ openOn: "triggerDevice" }), { firedHere: true }), { kind: "page" });
        assert.deepEqual(taskPresentation(task({ openOn: "triggerDevice" }), { firedHere: false }), { kind: "inboxOnly" });
    });

    it("opens an all-devices task everywhere", () => {
        assert.deepEqual(taskPresentation(task({ openOn: "allDevices" }), { firedHere: false }), { kind: "page" });
        assert.deepEqual(taskPresentation(task({ openOn: "allDevices" }), { firedHere: true }), { kind: "page" });
    });

    it("opens the next triggering-device step of a job taken over from Open tasks", () => {
        // The job was fired in an earlier session (or elsewhere): this phone does not know it.
        const firedJobs = createIdRing(FIRED_JOBS_CAPACITY);
        const next = task({ _hid: OTHER, openOn: "triggerDevice" });
        assert.deepEqual(taskPresentation(next, { firedHere: firedJobs.has(next.jobId) }), { kind: "inboxOnly" });

        takeOverJob(firedJobs, task({ openOn: "triggerDevice" }));

        assert.deepEqual(taskPresentation(next, { firedHere: firedJobs.has(next.jobId) }), { kind: "page" });
    });

    it("takes over nothing for a task without a job", () => {
        const firedJobs = createIdRing(FIRED_JOBS_CAPACITY);
        takeOverJob(firedJobs, task({ jobId: "" }));
        assert.deepEqual(firedJobs.values(), []);
    });

    it("keeps hidden and unknown tasks in the inbox, also for jobs fired here", () => {
        for (const openOn of ["none", "somewhere"]) {
            const raw = task({ openOn: openOn as IWorkflowTaskWire["openOn"] });
            assert.deepEqual(taskPresentation(raw, { firedHere: true }), { kind: "inboxOnly" }, String(openOn));
        }
    });

    it("opens a mode-less task (no openOn) only for a job fired here, as before the choice existed", () => {
        assert.deepEqual(taskPresentation(task(), { firedHere: true }), { kind: "page" });
        assert.deepEqual(taskPresentation(task(), { firedHere: false }), { kind: "inboxOnly" });
    });

    it("renders a form task natively only with a renderer the shell knows", () => {
        const scan = task({ openOn: "triggerDevice", presentation: { renderer: "scanner", field: "code" } });
        assert.deepEqual(taskPresentation(scan, { firedHere: true, renderers: [] }), { kind: "page" });
        assert.deepEqual(taskPresentation(scan, { firedHere: true, renderers: ["scanner"] }),
            { kind: "scanner", presentation: { renderer: "scanner", field: "code", options: {} } });
        assert.deepEqual(taskPresentation(scan, { firedHere: false, renderers: ["scanner"] }), { kind: "inboxOnly" });
        const other = task({ openOn: "allDevices", presentation: { renderer: "signature", field: "file" } });
        assert.deepEqual(taskPresentation(other, { firedHere: true, renderers: ["signature"] }), { kind: "page" });
    });

    it("opens a code scan task as the scanner by default, with its tolerant hints", () => {
        assert.deepEqual(NATIVE_TASK_RENDERERS, ["scanner", "camera", "documentScanner"]);
        const scan = task({
            openOn: "triggerDevice",
            presentation: {
                renderer: "scanner",
                field: "code",
                options: { formatField: "format", formats: ["ean13", "nope", "ean13", "qr"], pattern: "\\d{13}" },
            },
        });
        assert.deepEqual(taskPresentation(scan, { firedHere: true }), {
            kind: "scanner",
            presentation: { renderer: "scanner", field: "code", options: { formatField: "format", formats: ["ean13", "qr"], pattern: "\\d{13}" } },
        });
        // Opened from Open tasks: the same view, whoever fired the job.
        assert.equal(openedTaskView(scan).kind, "scanner");
    });

    it("drops an unsafe pattern and shows a scanner hint without field as the page", () => {
        const unsafe = task({ presentation: { renderer: "scanner", field: "code", options: { pattern: "(a+)+" } } });
        assert.deepEqual(openedTaskView(unsafe), { kind: "scanner", presentation: { renderer: "scanner", field: "code", options: {} } });
        assert.deepEqual(openedTaskView(task({ presentation: { renderer: "scanner" } })), { kind: "page" });
    });

    it("shows a display task and an unusable hint as the page", () => {
        const display = task({ kind: "display", presentation: { renderer: "scanner" } });
        assert.deepEqual(openedTaskView(display, ["scanner"]), { kind: "page" });
        const broken = task({ presentation: { renderer: "" } });
        assert.deepEqual(openedTaskView(broken, [""]), { kind: "page" });
        assert.deepEqual(openedTaskView(task()), { kind: "page" });
    });
});

describe("camera tasks (Capture photo)", () => {
    it("open as the camera with the read presentation and intake", () => {
        const camera = task({
            openOn: "triggerDevice",
            presentation: { renderer: "camera", options: { allowGallery: true, maxLongEdge: 1600 } },
            fileIntake: INTAKE,
        });
        assert.deepEqual(taskPresentation(camera, { firedHere: true }), {
            kind: "camera",
            presentation: { renderer: "camera", options: { allowGallery: true, maxLongEdge: 1600 } },
            intake: INTAKE,
        });
        assert.deepEqual(taskPresentation(camera, { firedHere: false }), { kind: "inboxOnly" });
        // Tolerant hints: no options are the defaults (no gallery, 2560 px).
        const plain = task({ presentation: { renderer: "camera" }, fileIntake: INTAKE });
        assert.deepEqual(openedTaskView(plain), {
            kind: "camera",
            presentation: { renderer: "camera", options: { allowGallery: false, maxLongEdge: 2560 } },
            intake: INTAKE,
        });
    });

    it("show as the page without a readable intake, unknown to the shell, or as a display", () => {
        const presentation = { renderer: "camera", options: { allowGallery: true } };
        assert.deepEqual(openedTaskView(task({ presentation })), { kind: "page" });
        assert.deepEqual(openedTaskView(task({ presentation, fileIntake: {} as IWorkflowTaskWire["fileIntake"] })), { kind: "page" });
        assert.deepEqual(openedTaskView(task({ presentation, fileIntake: INTAKE }), ["scanner"]), { kind: "page" });
        assert.deepEqual(openedTaskView(task({ kind: "display", presentation, fileIntake: INTAKE })), { kind: "page" });
    });

    it("an unknown renderer with an intake stays the page", () => {
        const other = task({ presentation: { renderer: "signature" }, fileIntake: INTAKE });
        assert.deepEqual(openedTaskView(other), { kind: "page" });
        assert.deepEqual(openedTaskView(other, ["signature"]), { kind: "page" });
    });
});

describe("document scanner tasks (Scan document)", () => {
    it("open as the document scanner with its intake; stored options are dropped", () => {
        const scan = task({ openOn: "triggerDevice", presentation: { renderer: "documentScanner" }, fileIntake: PDF_INTAKE });
        assert.deepEqual(taskPresentation(scan, { firedHere: true }), {
            kind: "documentScanner",
            presentation: { renderer: "documentScanner" },
            intake: PDF_INTAKE,
        });
        assert.deepEqual(taskPresentation(scan, { firedHere: false }), { kind: "inboxOnly" });
        const withOptions = task({ presentation: { renderer: "documentScanner", options: { pages: 3 } }, fileIntake: PDF_INTAKE });
        assert.deepEqual(openedTaskView(withOptions), { kind: "documentScanner", presentation: { renderer: "documentScanner" }, intake: PDF_INTAKE });
    });

    it("show as the page without a readable intake, unknown to the shell, or as a display", () => {
        const presentation = { renderer: "documentScanner" };
        assert.deepEqual(openedTaskView(task({ presentation })), { kind: "page" });
        assert.deepEqual(openedTaskView(task({ presentation, fileIntake: { maxFiles: 0 } as IWorkflowTaskWire["fileIntake"] })), { kind: "page" });
        assert.deepEqual(openedTaskView(task({ presentation, fileIntake: PDF_INTAKE }), ["scanner", "camera"]), { kind: "page" });
        assert.deepEqual(openedTaskView(task({ kind: "display", presentation, fileIntake: PDF_INTAKE })), { kind: "page" });
    });
});

describe("display tasks (Show information)", () => {
    it("open as the page under the same openOn rules as form tasks", () => {
        const display = (openOn?: IWorkflowTaskWire["openOn"]) => task({ kind: "display", ...(openOn ? { openOn } : {}) });
        assert.deepEqual(taskPresentation(display("triggerDevice"), { firedHere: true }), { kind: "page" });
        assert.deepEqual(taskPresentation(display("triggerDevice"), { firedHere: false }), { kind: "inboxOnly" });
        assert.deepEqual(taskPresentation(display("allDevices"), { firedHere: false }), { kind: "page" });
        assert.deepEqual(taskPresentation(display("none"), { firedHere: true }), { kind: "inboxOnly" });
        assert.deepEqual(taskPresentation(display(), { firedHere: true }), { kind: "page" });
        assert.deepEqual(taskPresentation(display(), { firedHere: false }), { kind: "inboxOnly" });
    });

    it("never render natively, also with a known renderer and a fired job", () => {
        const display = task({ kind: "display", openOn: "allDevices", presentation: { renderer: "scanner" } });
        assert.deepEqual(taskPresentation(display, { firedHere: true, renderers: ["scanner"] }), { kind: "page" });
    });

    it("open for a create signal of a job fired here like form tasks", () => {
        const tasks = [task({ kind: "display", openOn: "triggerDevice", formSchema: {} })];
        assert.equal(taskToOpenForSignal({ action: "create", taskHid: TASK }, tasks, context(["job-1"]))?._hid, TASK);
        assert.equal(taskToOpenForSignal({ action: "create", taskHid: TASK }, tasks, context(["job-2"])), undefined);
    });
});

describe("openTaskIcon", () => {
    it("marks a code scan task; a display task with a scanner hint stays a display", () => {
        const presentation = { renderer: "scanner", field: "code" };
        assert.equal(openTaskIcon(task({ presentation })), "qr-code-scanner");
        assert.equal(openTaskIcon(task({ kind: "display", presentation })), "info-outline");
        assert.equal(openTaskIcon(task({ presentation: { renderer: "scanner" } })), "assignment");
    });

    it("marks a camera task only with its intake; a display task with a camera hint stays a display", () => {
        const presentation = { renderer: "camera" };
        assert.equal(openTaskIcon(task({ presentation, fileIntake: INTAKE })), "photo-camera");
        assert.equal(openTaskIcon(task({ presentation })), "assignment");
        assert.equal(openTaskIcon(task({ kind: "display", presentation, fileIntake: INTAKE })), "info-outline");
    });

    it("marks a document scanner task only with its intake; a display task with that hint stays a display", () => {
        const presentation = { renderer: "documentScanner" };
        assert.equal(openTaskIcon(task({ presentation, fileIntake: PDF_INTAKE })), "document-scanner");
        assert.equal(openTaskIcon(task({ presentation })), "assignment");
        assert.equal(openTaskIcon(task({ kind: "display", presentation, fileIntake: PDF_INTAKE })), "info-outline");
    });

    it("tells a form from a display task; unknown and missing kinds are forms", () => {
        assert.equal(openTaskIcon(task({ kind: "display" })), "info-outline");
        assert.equal(openTaskIcon(task({ kind: "form" })), "assignment");
        assert.equal(openTaskIcon(task()), "assignment");
        assert.equal(openTaskIcon(task({ kind: "other" as IWorkflowTaskWire["kind"] })), "assignment");
    });
});

function context(fired: string[] = [], handled: string[] = []): ITaskEventContext {
    return { isFiredHere: (jobId) => fired.includes(jobId), isHandled: (hid) => handled.includes(hid) };
}

function event(action: string, content: unknown = TASK): unknown {
    return { source: ["workflowTask", ROLE], action, name: `workflowTask:${action}`, payload: { content, data: ROLE } };
}

describe("parseWorkflowTaskEvent", () => {
    it("reads create, update and open", () => {
        for (const action of ["create", "update", "open"]) {
            assert.deepEqual(parseWorkflowTaskEvent(event(action)), { action, taskHid: TASK }, action);
        }
    });

    it("refuses other sources, actions and payloads", () => {
        assert.equal(parseWorkflowTaskEvent({ ...(event("open") as object), source: ["workflowMessage", ROLE] }), undefined);
        assert.equal(parseWorkflowTaskEvent(event("delete")), undefined);
        assert.equal(parseWorkflowTaskEvent(event("open", "")), undefined);
        assert.equal(parseWorkflowTaskEvent(event("open", 5)), undefined);
        for (const raw of [undefined, null, "open", [], { source: "workflowTask", action: "open", payload: { content: TASK } }]) {
            assert.equal(parseWorkflowTaskEvent(raw), undefined, JSON.stringify(raw));
        }
    });

    it("lets only create and open open a task", () => {
        assert.equal(mayAutoOpen({ action: "create", taskHid: TASK }), true);
        assert.equal(mayAutoOpen({ action: "open", taskHid: TASK }), true);
        assert.equal(mayAutoOpen({ action: "update", taskHid: TASK }), false);
    });
});

describe("taskToOpenForSignal", () => {
    it("open: the announced task", () => {
        const tasks = [task({ _hid: OTHER }), task({ openOn: "allDevices", jobId: "elsewhere" })];
        assert.equal(taskToOpenForSignal({ action: "open", taskHid: TASK }, tasks, context())?._hid, TASK);
    });

    it("create: a triggering-device task of a job fired here", () => {
        const tasks = [task({ openOn: "triggerDevice" })];
        assert.equal(taskToOpenForSignal({ action: "create", taskHid: TASK }, tasks, context(["job-1"]))?._hid, TASK);
        assert.equal(taskToOpenForSignal({ action: "create", taskHid: TASK }, tasks, context(["job-2"])), undefined);
    });

    it("create: never a hidden task", () => {
        const tasks = [task({ openOn: "none" })];
        assert.equal(taskToOpenForSignal({ action: "create", taskHid: TASK }, tasks, context(["job-1"])), undefined);
    });

    it("never a task already shown, missing from the list, not open or for an update", () => {
        const open = [task({ openOn: "allDevices" })];
        assert.equal(taskToOpenForSignal({ action: "open", taskHid: TASK }, open, context([], [TASK])), undefined);
        assert.equal(taskToOpenForSignal({ action: "open", taskHid: OTHER }, open, context()), undefined);
        assert.equal(taskToOpenForSignal({ action: "open", taskHid: TASK }, [task({ status: "done" })], context()), undefined);
        assert.equal(taskToOpenForSignal({ action: "update", taskHid: TASK }, open, context(["job-1"])), undefined);
    });
});

describe("mayOpenInSlot", () => {
    const fired = (jobId: string) => jobId === "job-1";

    it("opens any task while idle", () => {
        assert.equal(mayOpenInSlot(task({ jobId: "elsewhere" }), "idle", fired), true);
    });

    it("opens over the user's pages only a task of a job fired here", () => {
        assert.equal(mayOpenInSlot(task(), "userPages", fired), true);
        assert.equal(mayOpenInSlot(task({ jobId: "elsewhere" }), "userPages", fired), false);
    });

    it("never opens while busy", () => {
        assert.equal(mayOpenInSlot(task(), "busy", fired), false);
    });
});
