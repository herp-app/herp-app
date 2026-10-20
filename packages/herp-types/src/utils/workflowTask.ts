/**
 * @file Shared reading of workflow user tasks for every client (web, phone WebView, native phone
 * shell) and the engine: where a fresh task opens on its own (`openOn`), what kind of task it is
 * (`kind`), the optional presentation hint a client may use to render a form task natively and
 * the record a `display` task shows (`displayTarget`).
 * Dependency-free on purpose: `herp-types/mobile` re-exports it, and that entry must not pull in
 * the rest of the package (see `mobile.test.ts`).
 */

/**
 * The `mode` values of the Ask-user-input node config (the designer's "Open automatically"
 * choice). An absent mode is NOT one of them: it keeps the behaviour of nodes created before
 * the choice existed (inbox + notification, see {@link workflowTaskOpenOn}); its task carries no
 * `openOn`, so the phone can keep opening it in a run it fired itself.
 * - `triggerDevice`: the device that started the run opens the task.
 * - `direct`: every online device of the assignees opens the task.
 * - `inbox`: no device opens it; the assignee role is notified.
 */
export const WORKFLOW_TASK_DELIVERY_MODES = ['triggerDevice', 'direct', 'inbox'] as const;
export type WorkflowTaskDeliveryMode = (typeof WORKFLOW_TASK_DELIVERY_MODES)[number];

/**
 * Where a freshly created task opens on its own; it always also waits in the assignees' open
 * tasks. Stored on the task (`IWorkflowTaskWire.openOn`).
 * - `triggerDevice`: the client that fired the trigger (it holds the job id) opens it. The
 *   server sends neither an open event nor a notification.
 * - `allDevices`: the server announces an `open` event to every online assignee.
 * - `none`: no client opens it; the assignee role gets a notification.
 */
export const WORKFLOW_TASK_OPEN_ON = ['triggerDevice', 'allDevices', 'none'] as const;
export type WorkflowTaskOpenOn = (typeof WORKFLOW_TASK_OPEN_ON)[number];

/**
 * The `openOn` of a node `mode` or of a stored task value. `direct` maps to `allDevices`;
 * the stored values pass through; `inbox`, an absent value and anything unknown are `none`,
 * so nodes and tasks created before the choice keep their inbox behaviour.
 */
export function workflowTaskOpenOn(raw: unknown): WorkflowTaskOpenOn {
    if (raw === 'direct') return 'allDevices';
    return (WORKFLOW_TASK_OPEN_ON as ReadonlyArray<unknown>).includes(raw) ? raw as WorkflowTaskOpenOn : 'none';
}

/**
 * Whether a client opens a freshly created task on its own. `firedHere` is true when this
 * client started the task's job (it registered the job id when its trigger call returned).
 * Shared by the web inbox and the phone so both decide the same way.
 */
export function taskAutoOpens(openOn: WorkflowTaskOpenOn, firedHere: boolean): boolean {
    if (openOn === 'allDevices') return true;
    if (openOn === 'triggerDevice') return firedHere;
    return false;
}

/**
 * Kinds of a workflow user task.
 * - `form`: the assignee fills in the task's `formSchema`; a submission validates against it.
 * - `display`: the task shows one record in a Display (`displayTarget`) and waits for an
 *   explicit acknowledge button; a submission carries no values.
 */
export const WORKFLOW_TASK_KINDS = ['form', 'display'] as const;
export type WorkflowTaskKind = (typeof WORKFLOW_TASK_KINDS)[number];

/** The kind of a stored task; absent or unknown values are `form` (tasks created before kinds). */
export function workflowTaskKind(raw: unknown): WorkflowTaskKind {
    return (WORKFLOW_TASK_KINDS as ReadonlyArray<unknown>).includes(raw) ? raw as WorkflowTaskKind : 'form';
}

/**
 * Optional hint how a client may render a `form` task natively instead of showing the form,
 * e.g. `{ renderer: "scanner", field: "code", options: { formats: ["qr"] } }`. A client that
 * knows the renderer renders it and still submits the task's form values the normal way; a
 * client that does not know it shows the form. The hint never changes validation: the
 * submission always validates against the task's form schema.
 */
export interface IWorkflowTaskPresentation {
    /** Renderer name; clients match it against the renderers they implement. */
    renderer: string;
    /** Form field the renderer fills (e.g. the field a scanned code is written to). */
    field?: string;
    /** Renderer-specific hints (flat JSON values); unknown keys are ignored by clients. */
    options?: Record<string, unknown>;
}

/** Longest accepted renderer / field name of a presentation hint. */
export const WORKFLOW_TASK_PRESENTATION_MAX_NAME_LENGTH = 64;

function presentationName(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const name = raw.trim();
    return name.length > 0 && name.length <= WORKFLOW_TASK_PRESENTATION_MAX_NAME_LENGTH ? name : undefined;
}

/**
 * The presentation hint of a stored task, read tolerantly: anything without a usable
 * `renderer` is no hint (undefined, the client shows the form). An unusable `field` or a
 * non-object `options` is dropped; `options` is copied shallowly.
 */
export function workflowTaskPresentation(raw: unknown): IWorkflowTaskPresentation | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const value = raw as Record<string, unknown>;
    const renderer = presentationName(value.renderer);
    if (!renderer) return undefined;
    const field = presentationName(value.field);
    const options = value.options && typeof value.options === 'object' && !Array.isArray(value.options)
        ? { ...(value.options as Record<string, unknown>) }
        : undefined;
    return {
        renderer,
        ...(field ? { field } : {}),
        ...(options ? { options } : {}),
    };
}

/**
 * What a `display` task shows (`IWorkflowTaskWire.displayTarget`): one record in a Display,
 * read-only and under the assignee's own read permissions.
 */
export interface IWorkflowTaskDisplayTarget {
    /** Content hid of the record (`Content__<bundle>__<entity>.<id>`). */
    contentId: string;
    /** Display hid. The engine resolves it when it creates the task (the node's Display, else the
     *  entity's default display, else its first display); a client falls back the same way when
     *  it is absent. */
    display?: string;
}

/**
 * The display target of a stored task, read tolerantly: anything without a non-empty
 * `contentId` string is no target (undefined); an unusable `display` is dropped.
 */
export function workflowTaskDisplayTarget(raw: unknown): IWorkflowTaskDisplayTarget | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const value = raw as Record<string, unknown>;
    const contentId = typeof value.contentId === 'string' ? value.contentId.trim() : '';
    if (contentId.length === 0) return undefined;
    const display = typeof value.display === 'string' ? value.display.trim() : '';
    return { contentId, ...(display.length > 0 ? { display } : {}) };
}
