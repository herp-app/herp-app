import type { IValues } from "./general.js";
import type { ISchema } from "./ISchema.js";
import type { IWorkflowTaskDisplayTarget, IWorkflowTaskPresentation, WorkflowTaskKind, WorkflowTaskOpenOn } from "./utils/workflowTask.js";
import type { IWorkflowTaskFileIntake } from "./utils/workflowTaskCapture.js";

/**
 * @file Workflow wire contract shared by api, web and phone: the workflow document, node type
 * ids (incl. the list nodes and the pair that lets a workflow start others: the node "start other
 * workflows" and the trigger "started by another workflow") and descriptors (incl. the palette
 * sub-group), the loop nesting limit
 * and iteration paths, job and user-task wire shapes (the whole job, the job summary of the run list
 * with the status counts, a task's file intake and uploaded
 * files), and the small tolerant readers of node configs (switch cases, task buttons, acknowledge
 * buttons and their branches, dialog size).
 */

/**
 * How concurrent jobs of the same workflow are handled (per resolved
 * concurrency key when one is configured, else workflow-wide):
 *   - parallel:      unlimited concurrent jobs (default)
 *   - queue:         new jobs wait until the running one finishes (chained)
 *   - coalesce:      like queue, but a start joins a job of its key that the
 *                    same trigger started and that has not begun yet; that job
 *                    keeps the trigger data of the first start, so it suits
 *                    workflows that load what they work on (e.g. recalculating
 *                    the record the key names)
 *   - cancelRunning: a new job cancels the currently running one
 *   - drop:          new triggers are discarded while a job runs or waits
 */
export type WorkflowConcurrencyPolicy = 'parallel' | 'queue' | 'coalesce' | 'cancelRunning' | 'drop';

/**
 * When the jobs of a workflow run:
 *   - normal:     as soon as a runner slot is free (default)
 *   - background: only while no normal job waits, and never in the last
 *                 runner slot. The runs a background job starts and the
 *                 workflows its writes trigger run in the background too, so
 *                 mass work (recalculating many records after a change)
 *                 never holds up what people do.
 */
export type WorkflowPriority = 'normal' | 'background';

export interface IWorkflowConcurrency {
    policy: WorkflowConcurrencyPolicy;
    /** Expression resolving to a scope key (e.g. the triggering content's hid);
     *  the policy applies per key. Absent = policy applies workflow-wide. */
    key?: string;
}

/** A configured node instance inside a workflow. */
export interface IWorkflowNode {
    /** Unique within the workflow; edges reference it and its outputs are
     *  published to the job context under `nodes.<id>`. */
    id: string;
    /** Hid of the node type (core-registered or delivered by an app). */
    nodeType: string;
    label?: string;
    /** Author note shown on the canvas node — the "why" of this node
     *  (e.g. "Lookup similar customers"). */
    comment?: string;
    /** Designer canvas position; ignored by the engine. */
    position?: {
        x: number;
        y: number;
    };
    /** Designer canvas size of loop containers (manually resizable); ignored
     *  by the engine. */
    width?: number;
    height?: number;
    /** Design-time settings, validated against the node type's configurationSchema. */
    config?: Record<string, unknown>;
    /** Runtime inputs; values may contain {{...}} expressions resolved against
     *  the job context when the node executes. */
    inputs?: Record<string, unknown>;
    /** Id of the container node this node belongs to (loop containers like
     *  forEach/while). Child nodes and their edges are executed by the
     *  container's subgraph runner, never by the main scheduler. Containers
     *  may sit inside containers up to {@link WORKFLOW_MAX_CONTAINER_DEPTH}
     *  levels; edges only connect siblings of the same container. */
    parent?: string;
}

/**
 * How deep loop containers may be nested: a top-level container is level 1,
 * a container inside it level 2, and so on. Deeper nesting is refused when a
 * workflow is saved and, as a backstop for hand-edited ymls, at runtime.
 *
 * Inside a loop body `{{context(loop:item)}}` / `{{context(loop:index)}}`
 * address the INNERMOST loop; every enclosing loop (the innermost included)
 * is addressable by its container node id:
 * `{{context(loops:<containerId>/item)}}` / `{{context(loops:<containerId>/index)}}`
 * (conditions: `loops.<containerId>.index`). A While scope has `index` only.
 * The id is a path segment there, so container ids must not contain `.`,
 * `/`, `:` or `;` to be addressable (designer ids `n<k>` always are).
 */
export const WORKFLOW_MAX_CONTAINER_DEPTH = 3;

/** One level of a loop iteration path: the container and its 0-based pass. */
export interface IWorkflowIterationStep {
    containerId: string;
    iteration: number;
}

/** The readable form of an iteration path, outermost first:
 *  `positions[3].steps[2]`; empty for a top-level run. */
export function formatWorkflowIterationPath(path: ReadonlyArray<IWorkflowIterationStep> | undefined): string {
    return (path ?? []).map(step => `${step.containerId}[${step.iteration}]`).join('.');
}

/** A control-flow edge. Data never travels along edges — nodes read from the
 *  job context; edges only decide which node may run next. */
export interface IWorkflowEdge {
    /** Source node id. */
    from: string;
    /** Named output branch of the source node (e.g. an If node exposes
     *  `true`/`false`). Defaults to `default`. */
    fromBranch?: string;
    /** Target node id. */
    to: string;
}

/** A workflow configuration document (`*.workflow.yml`). */
export interface IWorkflow extends IValues {
    type: 'workflow';
    bundle: string;
    name: string;
    label: string;
    description?: string;
    /** Material icon name — workflow meta, shown in lists/menus. */
    icon?: string;
    /** Full tracing: persist per-node input/output snapshots and stream
     *  context deltas to the job SharedDocument. Off = milestone records only. */
    debug?: boolean;
    /** true suspends NEW runs: triggers stop firing and manual starts are
     *  rejected, while the configuration and already-created jobs are kept.
     *  Absent = active. */
    disabled?: boolean;
    /** The people a task of a run is assigned to may cancel that task, which cancels the whole
     *  run. Read when a task is created, so a change applies to new tasks only. */
    cancellable?: boolean;
    concurrency?: IWorkflowConcurrency;
    /** When the jobs run; absent = normal (see WorkflowPriority). */
    priority?: WorkflowPriority;
    /** Job timeout in seconds of active execution time (suspended/waiting time
     *  is excluded). */
    timeout?: number;
    /** Execution identity: absent = jobs run with the triggering user's
     *  permissions; a user hid runs all jobs as that user. */
    runAs?: string;
    nodes?: IWorkflowNode[];
    edges?: IWorkflowEdge[];
}

// ── Core node type ids ─────────────────────────────────────────────────

/**
 * Registry ids of the CORE node types (`IWorkflowNode.nodeType`) — the single
 * source for the api node classes, the save-time config gates and the
 * designer's per-type behavior. App node types are namespaced by their
 * app name and never appear here. Renaming an id is a BREAKING change for
 * persisted workflows — never do it casually.
 */
export const WORKFLOW_NODE_TYPES = {
    triggerContentEvent: 'workflow/trigger/contentEvent',
    triggerManual: 'workflow/trigger/manual',
    triggerMenu: 'workflow/trigger/menu',
    triggerMobile: 'workflow/trigger/mobile',
    triggerCron: 'workflow/trigger/cron',
    triggerScheduledQuery: 'workflow/trigger/scheduledQuery',
    triggerScan: 'workflow/trigger/scan',
    triggerStartedByWorkflow: 'workflow/trigger/startedByWorkflow',
    fetch: 'workflow/data/fetch',
    fetchList: 'workflow/data/fetchList',
    search: 'workflow/data/search',
    findReferences: 'workflow/data/findReferences',
    create: 'workflow/data/create',
    clone: 'workflow/data/clone',
    update: 'workflow/data/update',
    delete: 'workflow/data/delete',
    addAsset: 'workflow/data/addAsset',
    notify: 'workflow/data/notify',
    nextNumber: 'workflow/data/nextNumber',
    askUser: 'workflow/data/askUser',
    showInformation: 'workflow/data/showInformation',
    scanCode: 'workflow/data/scanCode',
    capturePhoto: 'workflow/data/capturePhoto',
    scanDocument: 'workflow/data/scanDocument',
    listNew: 'workflow/list/new',
    listAppend: 'workflow/list/append',
    listRemove: 'workflow/list/remove',
    if: 'workflow/logic/if',
    switch: 'workflow/logic/switch',
    forEach: 'workflow/logic/forEach',
    while: 'workflow/logic/while',
    startWorkflows: 'workflow/logic/startWorkflows',
    debug: 'workflow/utility/debug',
    delay: 'workflow/utility/delay',
    value: 'workflow/utility/value',
    convert: 'workflow/utility/convert',
    variables: 'workflow/utility/variables',
    logMessage: 'workflow/utility/logMessage',
    navigate: 'workflow/utility/navigate',
    end: 'workflow/utility/end',
    message: 'workflow/utility/message',
    comment: 'workflow/utility/comment',
} as const;

export type WorkflowNodeTypeId = (typeof WORKFLOW_NODE_TYPES)[keyof typeof WORKFLOW_NODE_TYPES];

/** The branch edges attach to when `IWorkflowEdge.fromBranch` is absent, and
 *  the single branch of every plain node — part of the wire contract. */
export const WORKFLOW_DEFAULT_BRANCH = 'default';

/** The static `workflow.*` job-meta paths the engine seeds into every job
 *  context — shared by the trigger app (writer) and the designer's pill
 *  picker / condition options (readers). */
export const WORKFLOW_JOB_META_PATHS = ['name', 'label', 'hid', 'startedAt'] as const;

/** One VALID entry of a Switch node's `config.cases`. */
export interface IWorkflowSwitchCase {
    /** Branch name edges attach to. */
    branch: string;
    /** Mingo filter (or JSON string / IFilter wrapper — read it with
     *  `parseWorkflowConditions`). */
    conditions?: unknown;
}

/** The valid entries of a Switch node's `config.cases` in declaration order:
 *  non-object entries and entries without a non-empty string `branch` drop —
 *  shared by the engine's Switch node, the save-time conditions gate and the
 *  designer's cases editor. */
export function workflowSwitchCases(raw: unknown): IWorkflowSwitchCase[] {
    const list = Array.isArray(raw) ? raw : [];
    const cases: IWorkflowSwitchCase[] = [];
    for (const entry of list) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const { branch, conditions } = entry as { branch?: unknown; conditions?: unknown };
        if (typeof branch !== 'string' || branch.length === 0) continue;
        cases.push({ branch, conditions });
    }
    return cases;
}

/** The branch handles a Switch node exposes: every case branch once, in
 *  declaration order, plus the always-present default branch — shared by the
 *  designer's handle derivation and anything reasoning about Switch edges. */
export function workflowSwitchBranches(rawCases: unknown): string[] {
    const branches: string[] = [];
    for (const { branch } of workflowSwitchCases(rawCases)) {
        if (!branches.includes(branch)) branches.push(branch);
    }
    if (!branches.includes(WORKFLOW_DEFAULT_BRANCH)) branches.push(WORKFLOW_DEFAULT_BRANCH);
    return branches;
}

// ── Node type descriptor (wire format of GET /api/workflows/nodeTypes) ──

export type WorkflowNodeTypeGroup = 'trigger' | 'data' | 'logic' | 'calculation' | 'app' | 'utility';

/**
 * Serializable descriptor of a registered workflow node type — the single
 * shared shape of the designer palette payload. The API narrows the schema
 * fields to its richer runtime ISchema; the web app extends it with
 * designer-local flags.
 */
export interface INodeTypeDescriptor {
    /** Stable registry id referenced by `IWorkflowNode.nodeType`,
     *  e.g. `workflow/logic/if`. App node types are namespaced by their
     *  app name. */
    id: string;
    group: WorkflowNodeTypeGroup;
    /** Collapsible heading inside the group in the designer palette (e.g.
     *  "Lists"); absent = the node is listed directly under its group. */
    subGroup?: string;
    label: string;
    description?: string;
    /** Material icon name. */
    icon?: string;
    /** Named output branches (edges attach to a branch). */
    branches: string[];
    /** Canvas config summary: template lines with `{config.<key>}` /
     *  `{inputs.<key>}` tokens the designer resolves against the LIVE node
     *  values (e.g. "{config.bundle}/{config.entity}"). Lines whose tokens
     *  are all empty are dropped. */
    summary?: string[];
    /** Triggers have no input handle and accept no incoming edges. */
    trigger: boolean;
    /** True: the node takes arbitrary key/value inputs instead of a fixed
     *  input schema — the designer renders a key/value editor. */
    freeformInputs: boolean;
    /** True when the node type can undo its effect after a job failure
     *  (best-effort compensation). */
    compensable: boolean;
    /** True for loop containers (forEach/while): rendered as a group node
     *  whose children carry `IWorkflowNode.parent`. */
    container: boolean;
    /** True when the node can only complete by suspending the job (user
     *  tasks, delays). Loop bodies never suspend, so such nodes are refused
     *  inside containers at save. App nodes stay false: whether they go
     *  async is decided at runtime. */
    alwaysSuspends?: boolean;
    /** True for purely structural nodes (comment boxes): the engine never
     *  schedules them, edges cannot touch them, the designer renders them
     *  behind the regular nodes. */
    decorative?: boolean;
    /** Environment requirements in `workflow.<metaKey>` form (e.g.
     *  `workflow.runAs`). The designer shows an error chip while unmet;
     *  the runtime keeps enforcing its own guards. */
    requires?: string[];
    /** Config a node of this type starts with when the designer adds it.
     *  Applied once at creation only — unlike a field `defaultValue`, it never
     *  fills an absent key of an existing node, so changing the preset for
     *  new nodes leaves saved nodes' behaviour untouched. */
    initialConfig?: Record<string, unknown>;
    configurationSchema?: ISchema;
    inputSchema?: ISchema;
    outputSchema?: ISchema;
    /** Outputs whose fields a `schema` setting of the node defines, as
     *  output key → config key (an app node's answer shaped by its output
     *  schema). The designer offers those fields as pills; while the setting
     *  is empty the declared output field stands. */
    outputSchemaFrom?: Record<string, string>;
}

// ── Job wire types (REST `/workflows/jobs…` + live SharedDocument) ──────

/** `compensating` = fenced transition while the engine undoes done nodes of
 *  a failed job; `compensated` = the failure sweep undid at least one effect. */
export type WorkflowJobStatus =
    | 'pending' | 'running' | 'suspended' | 'compensating'
    | 'done' | 'failed' | 'cancelled' | 'compensated';

/** Every job status, active ones first, in the order the run list shows them. */
export const WORKFLOW_JOB_STATUSES: ReadonlyArray<WorkflowJobStatus> = [
    'pending', 'running', 'suspended', 'compensating',
    'done', 'failed', 'cancelled', 'compensated',
];

/** How many jobs have each status (REST `/workflows/jobs/counts`). Every status is present. */
export type WorkflowJobStatusCounts = Record<WorkflowJobStatus, number>;

/** `cancelled` marks a loop container aborted because the job's cancellation
 *  was requested mid-loop (not a node failure). */
export type WorkflowNodeRunStatus = 'done' | 'failed' | 'suspended' | 'cancelled';

export type WorkflowJobLogLevel = 'info' | 'warning' | 'error';

export interface IWorkflowJobLogEntryWire {
    level: WorkflowJobLogLevel;
    message: string;
    at: string;
}

/** One node execution record as it arrives over the wire (ISO date strings).
 *  Loop child runs carry their real node id plus `containerId`/`iteration`
 *  (the innermost level) and the full `iterationPath`. */
export interface IWorkflowNodeRunWire {
    nodeId: string;
    nodeType: string;
    attempt: number;
    status: WorkflowNodeRunStatus;
    branch?: string;
    /** Loop child runs only: the innermost container this run executed under. */
    containerId?: string;
    /** Loop child runs only: the 0-based iteration of the innermost container pass. */
    iteration?: number;
    /** Loop child runs only: every enclosing loop level, outermost first —
     *  the last step repeats `containerId`/`iteration`. */
    iterationPath?: IWorkflowIterationStep[];
    startedAt: string;
    endedAt?: string;
    error?: string;
    logs: IWorkflowJobLogEntryWire[];
    /** Only present on debug jobs (milestone level strips snapshots). */
    inputs?: Record<string, unknown>;
    outputs?: Record<string, unknown>;
}

/** Why effects of a job were never undone: it was cancelled, or its execution
 *  crashed, after compensable runs had taken effect — neither path runs an undo. */
export type WorkflowJobLeftoversCause = 'cancelled' | 'crashed';

/** One effect no undo ran over: the run's node and what it affected, as its
 *  node type names it (e.g. the hid of the record a Create run made). */
export interface IWorkflowJobLeftoverEffect {
    nodeId: string;
    target?: string;
}

/** What a job left behind without an undo attempt. Always comes with
 *  `compensationIncomplete`, so it blocks the once-per-record trigger the same
 *  way until an admin resolves the job. */
export interface IWorkflowJobLeftovers {
    cause: WorkflowJobLeftoversCause;
    /** In execution order, capped; `omitted` counts the effects beyond the list. */
    effects: IWorkflowJobLeftoverEffect[];
    omitted?: number;
}

/** A workflow job as it arrives over the wire — REST (`/workflows/jobs/:id`) or
 *  the live SharedDocument projection (`/workflowJob/<jobId>`). */
export interface IWorkflowJobWire {
    _id: string;
    /** Only on the live SharedDocument projection (document carrier = job id). */
    _hid?: string;
    workflowHid: string;
    workflowName: string;
    bundle: string;
    status: WorkflowJobStatus;
    /** When the runner claims the job; absent on jobs stored before priorities existed = normal. */
    priority?: WorkflowPriority;
    nodeRuns: IWorkflowNodeRunWire[];
    debug: boolean;
    error?: string;
    waitState?: { nodeId: string; reason: string; wakeAt?: string; payload?: Record<string, unknown> };
    /** Only present on debug jobs. */
    context?: {
        trigger: Record<string, unknown>;
        nodes: Record<string, Record<string, unknown>>;
        vars: Record<string, unknown>;
        workflow: Record<string, unknown>;
    };
    cancellationRequested?: boolean;
    /** The failure sweep could not undo everything, or the job was cancelled or
     *  crashed after taking effect: records of this job may still exist. Until an
     *  admin resolves it (`POST /workflows/jobs/:id/resolve`) the job blocks its
     *  once-per-record trigger. */
    compensationIncomplete?: boolean;
    /** Cancelled or crashed after taking effect: what was never undone. */
    leftovers?: IWorkflowJobLeftovers;
    compensationResolvedAt?: string;
    compensationResolvedByHid?: string;
    createdAt: string;
    updatedAt: string;
    startedAt?: string;
    endedAt?: string;
}

/** A workflow job as the run list shows it (REST `/workflows/jobs`): without its trace, context and
 *  workflow snapshot, with the settings the run had. The whole job comes from `/workflows/jobs/:id`. */
export interface IWorkflowJobSummaryWire {
    _id: string;
    workflowHid: string;
    workflowName: string;
    bundle: string;
    status: WorkflowJobStatus;
    /** Absent on jobs stored before priorities existed = normal. */
    priority?: WorkflowPriority;
    /** The concurrency policy of the workflow when the job was made; absent = parallel. */
    concurrencyPolicy?: WorkflowConcurrencyPolicy;
    /** The concurrency key the job resolved; absent = the policy applies workflow-wide. */
    concurrencyKey?: string;
    debug: boolean;
    timeoutSeconds?: number;
    triggeredByHid?: string;
    runAsHid?: string;
    error?: string;
    /** What a suspended job waits for. */
    waitState?: { nodeId: string; reason: string; wakeAt?: string };
    cancellationRequested?: boolean;
    compensationIncomplete?: boolean;
    leftovers?: IWorkflowJobLeftovers;
    compensationResolvedAt?: string;
    createdAt: string;
    updatedAt: string;
    startedAt?: string;
    endedAt?: string;
}

export type WorkflowTaskStatus = 'open' | 'done' | 'cancelled';

/** A workflow user task as it arrives over the wire (`/workflows/tasks`).
 *  Assignment is per role; the correlation token that wakes the suspended
 *  job lives only in the job's waitState, never on the task. */
export interface IWorkflowTaskWire {
    _hid: string;
    title: string;
    description?: string;
    /** `ISchema` field map or `IWorkflowUserForm` blob — read it with
     *  `parseWorkflowUserForm`. Present on `form` tasks; a `display` task
     *  has none (it may arrive as an empty object) — branch on `kind`. */
    formSchema?: unknown;
    assigneeRole: string;
    status: WorkflowTaskStatus;
    jobId: string;
    nodeId: string;
    due?: string;
    /** Ordered dialog buttons (the node's effective list — always contains
     *  at least one submitting button). */
    buttons?: IWorkflowTaskButton[];
    /** Prefill of the fill-in form (resolved against the job context). */
    initialValues?: Record<string, unknown>;
    /** How wide the fill-in dialog opens — read it with `workflowTaskDialogSize`. */
    dialogSize?: WorkflowTaskDialogSize;
    /** Task kind — read it with `workflowTaskKind` (absent = `form`). */
    kind?: WorkflowTaskKind;
    /** Where the fresh task opens on its own — read it with `workflowTaskOpenOn`
     *  and decide with `taskAutoOpens`. Absent: the node had no mode (nodes
     *  saved before the choice, and tasks created before it) — the server
     *  delivered it like `none` (notification); the phone still opens it in a
     *  run it fired itself, as before the choice existed. */
    openOn?: WorkflowTaskOpenOn;
    /** Optional native-rendering hint of a form task — read it with
     *  `workflowTaskPresentation`; clients that do not know the renderer
     *  show the form. */
    presentation?: IWorkflowTaskPresentation;
    /** The record a `display` task shows (Show information node) — read it
     *  with `workflowTaskDisplayTarget`. Absent on `form` tasks. */
    displayTarget?: IWorkflowTaskDisplayTarget;
    /** Which files the task takes (Capture photo, Scan document) — read it with
     *  `workflowTaskFileIntake`; absent or unreadable = the task takes no files.
     *  A form task with an intake and no readable form submits no values. */
    fileIntake?: IWorkflowTaskFileIntake;
    /** The files uploaded to the task so far, oldest first. Only the API's
     *  task routes fill it (projected from the stored entries); absent on a
     *  task that takes no files. */
    files?: IWorkflowTaskFileWire[];
    /** The assignees may cancel the task, which cancels its whole job (the workflow's
     *  "Cancellable" setting when the task was created). Absent = not cancellable. */
    cancellable?: boolean;
    values?: Record<string, unknown>;
    submittedBy?: string;
    /** Key of the button that completed the task. */
    button?: string;
    createdAt?: string;
    updatedAt?: string;
}

/** One file uploaded to a workflow user task, as the task routes list it.
 *  Its bytes are served by `GET /workflows/tasks/:task/files/:file`. */
export interface IWorkflowTaskFileWire {
    /** Id of the file within its task. */
    file: string;
    filename: string;
    contentType: string;
    size: number;
    /** Hid of the user who uploaded it. */
    uploadedBy: string;
    /** ISO timestamp of the upload. */
    at: string;
}

/**
 * One dialog button of an Ask-user-input task. The default submit button has
 * the reserved key `submit` and fires the node's `default` branch; every
 * other button fires the branch named after its key. `submit: false`
 * completes the task WITHOUT form values (no validation — e.g. a decline
 * button); job termination is the End node's business, wired to the
 * button's branch.
 */
export interface IWorkflowTaskButton {
    key: string;
    label?: string;
    /** false = complete without submitting the form values. Default true. */
    submit?: boolean;
    /** MUI palette color (primary | secondary | error | warning | success | info). */
    color?: string;
    /** Material icon name shown on the button. */
    icon?: string;
}

/** Reserved key of the standard submit button (fires the default branch). */
export const WORKFLOW_TASK_SUBMIT_KEY = 'submit';

/**
 * Widths of an Ask-user-input dialog. Steps, not pixels: an author picks how
 * much room the form needs, and every step still yields to a smaller screen
 * (the dialog never grows past the viewport). `small` is the classic form
 * dialog; `full` spans the viewport for wide content like a document preview.
 */
export const WORKFLOW_TASK_DIALOG_SIZES = ['small', 'medium', 'large', 'full'] as const;
export type WorkflowTaskDialogSize = (typeof WORKFLOW_TASK_DIALOG_SIZES)[number];

/** The dialog size of a task/node config; anything unknown is `small`. */
export function workflowTaskDialogSize(raw: unknown): WorkflowTaskDialogSize {
    return (WORKFLOW_TASK_DIALOG_SIZES as ReadonlyArray<unknown>).includes(raw) ? raw as WorkflowTaskDialogSize : 'small';
}

/** The effective ordered button list of a task/node config: invalid entries
 *  drop, an absent/empty list falls back to the standard submit button —
 *  shared by the engine node, the task dialog and the designer widget. */
export function workflowTaskButtons(raw: unknown): IWorkflowTaskButton[] {
    const list = Array.isArray(raw) ? raw : [];
    const buttons: IWorkflowTaskButton[] = [];
    for (const entry of list) {
        if (!entry || typeof entry !== 'object') continue;
        const button = entry as IWorkflowTaskButton;
        if (typeof button.key !== 'string' || button.key.length === 0) continue;
        if (buttons.some((existing) => existing.key === button.key)) continue;
        buttons.push({
            key: button.key,
            ...(typeof button.label === 'string' && button.label.length > 0 ? { label: button.label } : {}),
            submit: button.submit !== false,
            ...(typeof button.color === 'string' && button.color.length > 0 ? { color: button.color } : {}),
            ...(typeof button.icon === 'string' && button.icon.length > 0 ? { icon: button.icon } : {}),
        });
    }
    if (!buttons.some((button) => button.key === WORKFLOW_TASK_SUBMIT_KEY)) {
        buttons.unshift({ key: WORKFLOW_TASK_SUBMIT_KEY, submit: true });
    }
    return buttons;
}

/** Label of the standard acknowledge button of a `display` task when the
 *  node configures none. */
export const WORKFLOW_TASK_ACKNOWLEDGE_LABEL = 'OK';

/** The effective acknowledge buttons of a `display` task / Show information
 *  node config: {@link workflowTaskButtons} with the standard submit button
 *  labelled "OK" when it carries no label. Every button only acknowledges —
 *  a display task takes no values, so `submit` has no effect there. */
export function workflowTaskAcknowledgeButtons(raw: unknown): IWorkflowTaskButton[] {
    return workflowTaskButtons(raw).map((button) => (
        button.key === WORKFLOW_TASK_SUBMIT_KEY && !button.label
            ? { ...button, label: WORKFLOW_TASK_ACKNOWLEDGE_LABEL }
            : button
    ));
}

/** The branches of a node whose dialog buttons branch (Ask user input, Show
 *  information): the
 *  standard submit key fires `default`, every other effective button its own
 *  branch, in button order — shared by the designer's branch handles and the
 *  engine nodes. */
export function workflowTaskButtonBranches(config: { buttons?: unknown }): string[] {
    const branches: string[] = [WORKFLOW_DEFAULT_BRANCH];
    for (const button of workflowTaskButtons(config.buttons)) {
        if (button.key !== WORKFLOW_TASK_SUBMIT_KEY && !branches.includes(button.key)) {
            branches.push(button.key);
        }
    }
    return branches;
}

/** Target surface of a workflow-driven navigation. */
export type WorkflowNavigateTarget = 'sameTab' | 'newTab' | 'newPane';

/**
 * Wire payload of a `workflowNavigate` event (`payload.data` on the generic
 * `/events` stream, source `["workflowNavigate", <userHid>]`): the Navigate
 * node asks the target user's online clients to open a menu (or a content's
 * canonical view when no menu is configured). Fire-and-forget — an offline
 * user never sees it.
 */
export interface IWorkflowNavigateSignal {
    /** Target user (hid) — clients of other users ignore the event. */
    user: string;
    /** Menu to open (hid); absent = deep-link the content's default route. */
    menu?: string;
    /** Record to open at the target (hid). */
    contentId?: string;
    target: WorkflowNavigateTarget;
    /** Bring the opened tab/pane to front (default true). */
    focus: boolean;
}

/**
 * Wire payload of a `workflowMessage` event (`payload.data` on the generic
 * `/events` stream, source `["workflowMessage", <recipientHid>]`): the Show
 * message node asks the recipient's online clients to toast a message via
 * the system-log snackbar — no notification, no server log entry, an
 * offline recipient never sees it.
 */
export interface IWorkflowMessageSignal {
    /** Target hid — a user (exact match) or a role (membership match). */
    recipient: string;
    message: string;
    /** Snackbar severity. */
    level: 'info' | 'success' | 'warning' | 'error';
    /** Optional toast headline. */
    title?: string;
}

// ── Mobile triggers ────────────────────────────────────────────────────

/**
 * One home-screen card of the phone client (`GET /api/workflows/mobile-triggers`):
 * a mobile trigger node the caller may execute. Starting it goes through the
 * generic `POST /api/workflows/<workflow>/trigger` with `{ source: "mobile", trigger }`.
 */
export interface IMobileTrigger {
    /** Workflow hid — the `:id` of the trigger endpoint. */
    workflow: string;
    /** The node's configured key; absent for the workflow's only keyless mobile trigger. */
    trigger?: string;
    /** Node label, falls back to the workflow label. */
    label: string;
    /** Node description, falls back to the workflow description. */
    description?: string;
    /** Material icon name; falls back to the workflow icon. */
    icon?: string;
    color?: string;
    /** Trimmed card group; absent = ungrouped (listed first). */
    group?: string;
    /** Card order: lower first (0 when unset; absent from older servers); the list arrives sorted by it, groups by their lowest weight. */
    weight?: number;
}

// ── Menu triggers of an entity ─────────────────────────────────────────

/**
 * One workflow a person can start for a record of an entity (`GET /api/workflows/menu-triggers`):
 * a menu trigger node whose entity gate names that entity and that the caller may execute. Starting
 * it goes through the generic `POST /api/workflows/<workflow>/trigger` with
 * `{ source: "menu", trigger, contentId }`. The list arrives sorted like the phone's cards:
 * ungrouped first, groups by their lowest weight, inside a group by weight, then by label.
 */
export interface IWorkflowMenuTrigger {
    /** Workflow hid — the `:id` of the trigger endpoint. */
    workflow: string;
    /** The node's configured key; absent for the workflow's only keyless menu trigger. */
    trigger?: string;
    /** Node label, falls back to the workflow label. */
    label: string;
    /** Node description, falls back to the workflow description. */
    description?: string;
    /** Material icon name; falls back to the workflow icon. */
    icon?: string;
    /** Trimmed group; absent = ungrouped (listed first). */
    group?: string;
    /** Order: lower first (0 when unset). */
    weight: number;
}

// ── Shared conditions parsing ──────────────────────────────────────────

/**
 * Strict reading of a workflow `conditions` config value, shared by the API
 * engine (If/Switch/While, scheduled-query trigger) and the designer's
 * condition builder. Accepted shapes:
 *   - a plain mingo/Mongo-style filter object (the builder's storage format),
 *   - a JSON string of one (hand-written or copied configs),
 *   - an IFilter-shaped wrapper (`{ _hid, fields: {...} }` — the wire format
 *     of the reusable filter field), unwrapped to its `fields` map.
 * Absent values (undefined/null/empty string) mean "no conditions" and yield
 * `{}` (matches everything). UNREADABLE values (broken JSON, non-object)
 * yield `undefined` — callers must fail loudly instead of silently degrading
 * to a match-all filter.
 */
export function parseWorkflowConditions(value: unknown): Record<string, unknown> | undefined {
    let parsed: unknown = value;
    if (parsed === undefined || parsed === null) return {};
    if (typeof parsed === 'string') {
        if (parsed.trim() === '') return {};
        try {
            parsed = JSON.parse(parsed);
        } catch {
            return undefined;
        }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    const record = parsed as Record<string, unknown>;
    // IFilter wrapper: requires the `_hid` carrier next to `fields`, so a
    // legitimate condition on an input literally named "fields" never
    // unwraps by accident.
    if ('_hid' in record && 'fields' in record
        && record.fields && typeof record.fields === 'object' && !Array.isArray(record.fields)) {
        return record.fields as Record<string, unknown>;
    }
    return record;
}
