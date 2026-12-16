import type { IWorkflowTaskScannerPresentation } from "herp-core";
import type { IWorkflowTaskWire } from "herp-types";
import type { IWorkflowTaskCameraPresentation, IWorkflowTaskDocumentScannerPresentation, IWorkflowTaskFileIntake } from "herp-core/mobile";
import type { IIdRing } from "./idRing";
import {
    WORKFLOW_TASK_CAMERA_RENDERER,
    WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER,
    WORKFLOW_TASK_SCANNER_RENDERER,
    taskAutoOpens,
    workflowTaskCameraPresentation,
    workflowTaskDocumentScannerPresentation,
    workflowTaskFileIntake,
    workflowTaskKind,
    workflowTaskOpenOn,
    workflowTaskPresentation,
    workflowTaskScannerPresentation,
} from "herp-core/mobile";

/**
 * @file How the phone presents a workflow task. Pure module, used by useRun for tasks the job
 * watcher reports, by the task events on home, and for tasks the user taps in Open tasks.
 *
 * - A task that appears on its own (watcher, events) opens only when `taskAutoOpens` says so: a
 *   `triggerDevice` task for a job this phone fired, an `allDevices` task always. A task without
 *   `openOn` (its node has no mode, or it was created before the choice existed) keeps the old
 *   phone behaviour: it opens for a job this phone fired. Anything else (`none`, i.e. "Hidden on
 *   all devices", unknown values) stays `inboxOnly`: the run ends and the task waits in Open tasks.
 * - An opened task shows as the `/mobile.html` page, unless it is a form task whose presentation hint
 *   names a renderer this shell implements natively: `scanner` (Scan code node) opens the native
 *   `ScannerOverlay`, `camera` (Capture photo node) the native `CameraOverlay` and
 *   `documentScanner` (Scan document node) the native `DocumentScanOverlay` — the last two only
 *   with a readable file intake, the task's files are what they add. A scanner hint without a
 *   usable `field`, a camera or document scanner hint without an intake and renderers the shell
 *   does not know fall back to the page. Extension point: a new native renderer adds its name to
 *   {@link NATIVE_TASK_RENDERERS} and its own variant of {@link NativeTaskView}.
 * - Both kinds open the same way: a `display` task (Show information) is revealed as the task
 *   page like a form task — the page renders the record read-only with its acknowledge buttons and
 *   reports `submitted` — so the run flow does not branch on the kind; only the hint does.
 * - A task the user opens from Open tasks takes its job over to this phone ({@link takeOverJob}): the
 *   job's next `triggerDevice` steps then open here too, as if this phone had fired the job. So the
 *   user stays in a resumed job until it is done or they go back themselves.
 * - Open tasks rows show {@link openTaskIcon} per kind (a scanner task gets the scanner icon, a
 *   camera task the camera icon, a document scanner task the document scanner icon).
 */

/** Renderer names of `IWorkflowTaskPresentation` the shell renders natively. */
export const NATIVE_TASK_RENDERERS: ReadonlyArray<string> = [
    WORKFLOW_TASK_SCANNER_RENDERER,
    WORKFLOW_TASK_CAMERA_RENDERER,
    WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER,
];

/** A task rendered natively instead of the page. */
export type NativeTaskView =
    | { kind: "scanner"; presentation: IWorkflowTaskScannerPresentation }
    | { kind: "camera"; presentation: IWorkflowTaskCameraPresentation; intake: IWorkflowTaskFileIntake }
    | { kind: "documentScanner"; presentation: IWorkflowTaskDocumentScannerPresentation; intake: IWorkflowTaskFileIntake };

/** How an opened task shows. */
export type OpenedTaskView = { kind: "page" } | NativeTaskView;

export type TaskPresentation = { kind: "inboxOnly" } | OpenedTaskView;

type PresentedTask = Pick<IWorkflowTaskWire, "kind" | "openOn" | "presentation" | "fileIntake">;

/** The view of a task that opens (tapped in Open tasks, or one that opens on its own). */
export function openedTaskView(task: PresentedTask, renderers: ReadonlyArray<string> = NATIVE_TASK_RENDERERS): OpenedTaskView {
    // Only form tasks carry a native hint; a display task always shows as the page.
    if (workflowTaskKind(task.kind) !== "form") return { kind: "page" };
    const presentation = workflowTaskPresentation(task.presentation);
    if (!presentation || !renderers.includes(presentation.renderer)) return { kind: "page" };
    if (presentation.renderer === WORKFLOW_TASK_SCANNER_RENDERER) {
        const scanner = workflowTaskScannerPresentation(task.presentation);
        if (scanner) return { kind: "scanner", presentation: scanner };
    }
    if (presentation.renderer === WORKFLOW_TASK_CAMERA_RENDERER) {
        const camera = workflowTaskCameraPresentation(task.presentation);
        const intake = workflowTaskFileIntake(task.fileIntake);
        if (camera && intake) return { kind: "camera", presentation: camera, intake };
    }
    if (presentation.renderer === WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER) {
        const documentScanner = workflowTaskDocumentScannerPresentation(task.presentation);
        const intake = workflowTaskFileIntake(task.fileIntake);
        if (documentScanner && intake) return { kind: "documentScanner", presentation: documentScanner, intake };
    }
    return { kind: "page" };
}

/** Material icon names of an Open tasks row: per task kind, a code scan, photos to take and a document to scan. */
export const OPEN_TASK_ICONS = {
    form: "assignment",
    display: "info-outline",
    scanner: "qr-code-scanner",
    camera: "photo-camera",
    documentScanner: "document-scanner",
} as const;

/** The icon of an Open tasks row: a code to scan, photos to take, a document to scan, a form to fill, or information to acknowledge. */
export function openTaskIcon(task: Pick<IWorkflowTaskWire, "kind" | "presentation" | "fileIntake">): (typeof OPEN_TASK_ICONS)[keyof typeof OPEN_TASK_ICONS] {
    const kind = workflowTaskKind(task.kind);
    if (kind === "form" && workflowTaskScannerPresentation(task.presentation)) return OPEN_TASK_ICONS.scanner;
    if (kind === "form" && workflowTaskCameraPresentation(task.presentation) && workflowTaskFileIntake(task.fileIntake)) return OPEN_TASK_ICONS.camera;
    if (kind === "form" && workflowTaskDocumentScannerPresentation(task.presentation) && workflowTaskFileIntake(task.fileIntake)) {
        return OPEN_TASK_ICONS.documentScanner;
    }
    return OPEN_TASK_ICONS[kind];
}

export interface ITaskPresentationContext {
    /** This phone fired the task's job (a card's trigger or a page's `jobFired`). */
    firedHere: boolean;
    renderers?: ReadonlyArray<string>;
}

/** What to do with a task that appeared on its own (reported by the job watcher or the events). */
/**
 * The user opened this task from Open tasks: remember its job as one this phone runs, so the job's
 * next steps open here (see `firedHere` of {@link taskPresentation}).
 */
export function takeOverJob(firedJobs: Pick<IIdRing, "add">, task: Pick<IWorkflowTaskWire, "jobId">): void {
    if (task.jobId) firedJobs.add(task.jobId);
}

export function taskPresentation(task: PresentedTask, context: ITaskPresentationContext): TaskPresentation {
    // No openOn: a node without a mode — the phone opened every task of a run it fired before
    // the choice existed, and such nodes keep that behaviour.
    const legacyFiredHere = (task.openOn === undefined || task.openOn === null) && context.firedHere;
    if (!legacyFiredHere && !taskAutoOpens(workflowTaskOpenOn(task.openOn), context.firedHere)) return { kind: "inboxOnly" };
    return openedTaskView(task, context.renderers);
}
