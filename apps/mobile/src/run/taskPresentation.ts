import type { IWorkflowTaskScannerPresentation, IWorkflowTaskWire } from "herp-types";
import {
    WORKFLOW_TASK_SCANNER_RENDERER,
    taskAutoOpens,
    workflowTaskKind,
    workflowTaskOpenOn,
    workflowTaskPresentation,
    workflowTaskScannerPresentation,
} from "herp-types/mobile";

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
 *   `ScannerOverlay`. A scanner hint without a usable `field` and renderers the shell does not know
 *   fall back to the page. Extension point: a new native renderer adds its name to
 *   {@link NATIVE_TASK_RENDERERS} and its own variant of {@link NativeTaskView}.
 * - Both kinds open the same way: a `display` task (Show information) is revealed as the task
 *   page like a form task — the page renders the record read-only with its acknowledge buttons and
 *   reports `submitted` — so the run flow does not branch on the kind; only the hint does.
 * - Open tasks rows show {@link openTaskIcon} per kind (a scanner task gets the scanner icon).
 */

/** Renderer names of `IWorkflowTaskPresentation` the shell renders natively. */
export const NATIVE_TASK_RENDERERS: ReadonlyArray<string> = [WORKFLOW_TASK_SCANNER_RENDERER];

/** A task rendered natively instead of the page. */
export type NativeTaskView = { kind: "scanner"; presentation: IWorkflowTaskScannerPresentation };

/** How an opened task shows. */
export type OpenedTaskView = { kind: "page" } | NativeTaskView;

export type TaskPresentation = { kind: "inboxOnly" } | OpenedTaskView;

type PresentedTask = Pick<IWorkflowTaskWire, "kind" | "openOn" | "presentation">;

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
    return { kind: "page" };
}

/** Material icon names of an Open tasks row: per task kind, and a code scan. */
export const OPEN_TASK_ICONS = { form: "assignment", display: "info-outline", scanner: "qr-code-scanner" } as const;

/** The icon of an Open tasks row: a code to scan, a form to fill, or information to acknowledge. */
export function openTaskIcon(task: Pick<IWorkflowTaskWire, "kind" | "presentation">): (typeof OPEN_TASK_ICONS)[keyof typeof OPEN_TASK_ICONS] {
    const kind = workflowTaskKind(task.kind);
    if (kind === "form" && workflowTaskScannerPresentation(task.presentation)) return OPEN_TASK_ICONS.scanner;
    return OPEN_TASK_ICONS[kind];
}

export interface ITaskPresentationContext {
    /** This phone fired the task's job (a card's trigger or a page's `jobFired`). */
    firedHere: boolean;
    renderers?: ReadonlyArray<string>;
}

/** What to do with a task that appeared on its own (reported by the job watcher or the events). */
export function taskPresentation(task: PresentedTask, context: ITaskPresentationContext): TaskPresentation {
    // No openOn: a node without a mode — the phone opened every task of a run it fired before
    // the choice existed, and such nodes keep that behaviour.
    const legacyFiredHere = (task.openOn === undefined || task.openOn === null) && context.firedHere;
    if (!legacyFiredHere && !taskAutoOpens(workflowTaskOpenOn(task.openOn), context.firedHere)) return { kind: "inboxOnly" };
    return openedTaskView(task, context.renderers);
}
