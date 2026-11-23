import type Workflow from "../system/workflows/Workflow.js";
import type { IWorkflow } from "../system/workflows/Workflow.js";
import type { ExternalTriggerSource } from "../system/workflows/engine/WorkflowTriggerService.js";
import type { IMobileTrigger, IWorkflowMenuTrigger } from "herp-types";
import type Role from "../system/user/Role.js";
import type Permission from "../system/permissions/Permission.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import FilterService from "../system/filters/FilterService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import SchemaService from "../system/schemas/SchemaService.js";
import WorkflowSchema from "../system/workflows/WorkflowSchema.js";
import WorkflowConfigService from "../system/workflows/WorkflowConfigService.js";
import WorkflowTriggerService, { EXTERNAL_TRIGGER_NODE_TYPES } from "../system/workflows/engine/WorkflowTriggerService.js";
import JobStore from "../system/workflows/engine/JobStore.js";
import JobDocumentService from "../system/workflows/engine/JobDocumentService.js";
import type { WorkflowJobDocument } from "../system/workflows/engine/JobDocumentService.js";
import type SharedDocumentUser from "../system/sharedDocument/SharedDocumentUser.js";
import { projectJobDocument, sanitizeJobRecord } from "../system/workflows/engine/jobProjection.js";
import RunnerHost from "../system/workflows/engine/RunnerHost.js";
import WorkflowTaskService from "../system/workflows/tasks/WorkflowTaskService.js";
import NodeTypeService from "../system/workflows/engine/NodeTypeService.js";
import type { INodeTypeDescriptor } from "../system/workflows/engine/NodeType.js";
import type { IWorkflowJobRecord, JobStatus } from "../system/workflows/engine/types.js";
import BundleService from "../system/bundles/BundleService.js";
import NotFoundError from "../system/systemLogMessages/NotFoundError.js";
import SystemLogMessageService from "../system/systemLogMessages/SystemLogMessageService.js";
import { populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import User from "../system/user/User.js";
import EventLogResolver from "./EventLogResolver.js";
import ConfigTypeRegistry from "../system/configTypes/ConfigTypeRegistry.js";
import _ from "lodash";

/**
 * @file Provider of workflows: CRUD on workflow configurations, the node-type descriptors for the
 * designer (with populated config and input widgets), and everything gated by the per-workflow execute
 * permission chain — starting a workflow (manual, menu, mobile and scan triggers; an unknown
 * workflow is a NotFoundError), joining a job's live document and listing the mobile trigger
 * cards of the phone app. The only place that registers execute permissions. Job administration
 * (list, trace, cancel, resolving the leftovers of a failed undo) shares the Workflow
 * permissions. An update hands a description the designer cleared on to WorkflowConfigService as
 * null, so the yml loses it.
 */

const WORKFLOW_SCHEMA = "Workflow";
/** Trigger node types a role can be granted `execute` on per trigger key —
 *  every externally fired source. Manual, menu, mobile and scan triggers
 *  share one key namespace: equal keys share one permission. */
const EXECUTE_TRIGGER_NODE_TYPES: ReadonlyArray<string> = Object.values(EXTERNAL_TRIGGER_NODE_TYPES);

/** What every list of startable triggers carries: the phone's cards and the workflow actions of an entity. */
type ITriggerListEntry = Pick<IMobileTrigger, "workflow" | "trigger" | "label" | "description" | "icon" | "group" | "weight">;

/**
 * Resolver for workflow configurations: CRUD on workflow documents, gated by
 * the `Workflow` permission (read/create/update/delete) and persisted via
 * migration through WorkflowConfigService.
 *
 * It also gates everything behind the execute permission (starting a
 * workflow, joining a job's document, listing mobile trigger cards); running
 * jobs (claim/run) is the engine's concern.
 */
class WorkflowResolver {
    private static instance: WorkflowResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        for (const action of ["read", "create", "update", "delete"] as const) {
            permissionService.register(permissionService.createPermission({
                label: `Permission to ${action} a Workflow`,
                type: "allow",
                schema: WORKFLOW_SCHEMA,
                actions: [action],
            }));
        }
        // The execute chain (see _checkExecute): the root covers every workflow,
        // the workflows loaded at boot register their own levels below it.
        permissionService.register(permissionService.createPermission({
            label: "Permission to execute all Workflows",
            type: "allow",
            schema: WORKFLOW_SCHEMA,
            actions: ["execute"],
        }));
        for (const workflow of WorkflowConfigService.getInstance().getWorkflows().data) {
            this._registerExecutePermissions(workflow);
        }
        // The Show-message and Navigate nodes address their signals (source `[kind, recipient]`):
        // a message to a user or a role, a navigation to one user. Only the addressed clients hear
        // of them on `/events` — a message carries its text, a navigation the record it opens.
        const eventLog = EventLogResolver.getInstance();
        eventLog.registerEventGuard("workflowMessage", (viewer, event, roleHids) => {
            const recipient = String(event.source?.[1] ?? "");
            return recipient !== "" && (recipient === viewer.userHid || roleHids.has(recipient));
        });
        eventLog.registerEventGuard("workflowNavigate", (viewer, event) => String(event.source?.[1] ?? "") === viewer.userHid);
    }

    /**
     * Registers the execute permissions a workflow can be granted on:
     * `Workflow__<bundle>__<name>` for all its triggers, plus one per keyed
     * external trigger. Called at boot and whenever a workflow is saved, so
     * the role editor's catalogue follows the designer.
     */
    private _registerExecutePermissions(workflow: Workflow): void {
        const bundle = BundleService.getInstance().getBundleById(workflow.bundle.toString());
        if (!bundle) { return; }
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionService.createPermission({
            label: `Permission to execute all workflows of bundle {{t(${bundle.name})}}`,
            type: "allow",
            schema: `${WORKFLOW_SCHEMA}__${bundle.name}`,
            actions: ["execute"],
        }));
        const base = `${WORKFLOW_SCHEMA}__${bundle.name}__${workflow.name}`;
        permissionService.register(permissionService.createPermission({
            label: `Permission to execute the workflow {{t(${workflow.label})}}`,
            type: "allow",
            schema: base,
            actions: ["execute"],
        }));
        for (const node of workflow.nodes) {
            if (!EXECUTE_TRIGGER_NODE_TYPES.includes(node.nodeType)) { continue; }
            const key = this._nodeKey(node);
            if (!key) { continue; }
            permissionService.register(permissionService.createPermission({
                label: `Permission to execute the trigger ${key} of the workflow {{t(${workflow.label})}}`,
                type: "allow",
                schema: `${base}__${key}`,
                actions: ["execute"],
            }));
        }
    }

    public static getInstance(): WorkflowResolver {
        if (!WorkflowResolver.instance) {
            WorkflowResolver.instance = new WorkflowResolver();
        }
        return WorkflowResolver.instance;
    }

    private async _checkConfig(user: User, action: "read" | "create" | "update" | "delete"): Promise<void> {
        const roles = await user.getRoles();
        const permission = PermissionService.getInstance().createPermission({
            label: `Permission to ${action} a Workflow`, type: "allow", schema: WORKFLOW_SCHEMA, actions: [action],
        });
        PermissionService.getInstance().checkPermission(permission, roles);
    }

    public async getWorkflows(user: User, filter?: IFilter<IWorkflow>, q?: string): Promise<IListResponse<IWorkflow>> {
        await this._checkConfig(user, "read");
        const built = filter
            ? FilterService.getInstance().getFilterSchema(new WorkflowSchema()).build(filter)
            : undefined;
        const data = WorkflowConfigService.getInstance().getWorkflows({ filter: built, q }).data.map(w => w.cloneValues());
        return { data, length: data.length };
    }

    public async getWorkflowById(user: User, id: string): Promise<IWorkflow | undefined> {
        await this._checkConfig(user, "read");
        return WorkflowConfigService.getInstance().getWorkflowById(id)?.cloneValues();
    }

    public async createWorkflow(workflow: IWorkflow, user: User, source = "rest-api"): Promise<IWorkflow> {
        await this._checkConfig(user, "create");
        const schema = SchemaService.getInstance().getSchema("workflow");
        const toCreate = schema.build({ ...workflow, type: "workflow", _hid: undefined } as IWorkflow);
        const created = await WorkflowConfigService.getInstance().createWorkflow(toCreate.values as IWorkflow, source);
        this._registerExecutePermissions(created);
        return created.cloneValues();
    }

    public async updateWorkflow(id: string, workflow: Partial<IWorkflow>, user: User, source = "rest-api"): Promise<IWorkflow> {
        await this._checkConfig(user, "update");
        const existing = WorkflowConfigService.getInstance().getWorkflowById(id);
        if (!existing) { throw new Error(`Workflow ${id} not found`); }
        const schema = SchemaService.getInstance().getSchema("workflow");
        const toUpdate = schema.build({ ...existing.values, ...workflow } as IWorkflow, existing.values);
        // The build drops a description the designer cleared, and the service's build would take the
        // stored one back: it travels on as null, so the yml loses it. Only the description's: any
        // other setting cleared to null keeps its yml key, as before. A request without a body clears nothing.
        const cleared = _.pick(ConfigTypeRegistry.getInstance().clearedValues("workflow", workflow ?? {}), "description");
        const updated = await WorkflowConfigService.getInstance().updateWorkflow(id, { ...toUpdate.values, ...cleared } as IWorkflow, source);
        this._registerExecutePermissions(updated);
        return updated.cloneValues();
    }

    public async deleteWorkflow(id: string, user: User, source = "rest-api"): Promise<void> {
        await this._checkConfig(user, "delete");
        await WorkflowConfigService.getInstance().deleteWorkflow(id, source);
    }

    /**
     * The workflow config schema (with widgets populated) so the frontend can
     * render a create/edit form. Mirrors getTimelineSchema.
     */
    public async getWorkflowSchema(_user: User): Promise<{ schema: ISchema }> {
        return { schema: await populateSchemaWidgets(new WorkflowSchema().getDefinition()) };
    }

    /**
     * Node type descriptors for the designer palette and forms. The config
     * and input schemas are populated like getWorkflowSchema: a
     * `defaultInputWidget` hid (e.g. the mobile trigger's icon/color, an app
     * node's multiline prompt input) only renders as its widget once it
     * reaches the web as the widget object carrying `widgetType` — the
     * workflow designer has no store that could resolve bare hids.
     */
    public async getNodeTypes(user: User): Promise<IListResponse<INodeTypeDescriptor>> {
        await this._checkConfig(user, "read");
        const data = await Promise.all(NodeTypeService.getInstance().getNodeTypeDescriptors().map(async descriptor => ({
            ...descriptor,
            ...(descriptor.configurationSchema && { configurationSchema: await populateSchemaWidgets(descriptor.configurationSchema) }),
            ...(descriptor.inputSchema && { inputSchema: await populateSchemaWidgets(descriptor.inputSchema) }),
        })));
        return { data, length: data.length };
    }

    /**
     * The phone's home-screen cards: every mobile trigger node the caller
     * may execute (the per-workflow/per-key execute chain, see
     * _checkExecute). Disabled workflows and workflows whose bundle does not
     * resolve are skipped — one broken config must not empty every home
     * screen. Sorted ungrouped first, then by group, then by label.
     */
    public async getMobileTriggers(user: User): Promise<IListResponse<IMobileTrigger>> {
        const roles = await user.getRoles();
        const data = this._listTriggers<IMobileTrigger>(roles, "mobile", (config) => {
            const color = this._nonEmpty(config.color);
            return color ? { color } : {};
        });
        return { data, length: data.length };
    }

    /**
     * The workflow actions of the records of one entity: every menu trigger node whose entity gate
     * names that entity and that the caller may execute (the same execute chain as the start itself,
     * so what is listed can be started). The gate decides: it must name the entity, and its bundle,
     * when it names one, must match. A trigger without an entity gate takes any record and is no
     * action of a record, so it is not listed. Disabled workflows and workflows whose bundle does not
     * resolve are skipped. Sorted like the phone's cards.
     */
    public async getMenuTriggers(user: User, args: { bundle?: string; entity: string }): Promise<IListResponse<IWorkflowMenuTrigger>> {
        const bundle = (args.bundle ?? "").trim();
        const entity = (args.entity ?? "").trim();
        if (entity.length === 0) { return { data: [], length: 0 }; }
        const roles = await user.getRoles();
        const data = this._listTriggers<IWorkflowMenuTrigger>(roles, "menu", (config) => {
            const gateEntity = this._nonEmpty(config.entity);
            const gateBundle = this._nonEmpty(config.bundle);
            if (gateEntity !== entity) { return undefined; }
            if (gateBundle !== undefined && gateBundle !== bundle) { return undefined; }
            return {};
        });
        return { data, length: data.length };
    }

    /**
     * The trigger nodes of one external source the roles may execute, as list entries with the
     * fallbacks of a phone card (label, description and icon of the workflow) and in its order.
     * `extra` adds what only one kind of list carries; it leaves a node out by answering undefined.
     */
    private _listTriggers<T extends ITriggerListEntry>(
        roles: Array<Role>,
        source: "mobile" | "menu",
        extra: (config: Record<string, unknown>) => Partial<T> | undefined,
    ): T[] {
        const data: T[] = [];
        for (const workflow of WorkflowConfigService.getInstance().getWorkflows().data) {
            if (workflow.disabled || this._executeSchema(workflow) === undefined) { continue; }
            for (const node of workflow.nodes) {
                if (node.nodeType !== EXTERNAL_TRIGGER_NODE_TYPES[source]) { continue; }
                const config = (node.config ?? {}) as Record<string, unknown>;
                const more = extra(config);
                if (more === undefined) { continue; }
                const key = this._nodeKey(node);
                // Only list what the start path accepts: yml loaded at boot
                // or via reload skips save-time key validation, so duplicate
                // or ambiguous keys must not yield entries that fail or start
                // a different node.
                if (!this._startsNode(workflow, source, node.id, key)) { continue; }
                const schema = this._executeSchema(workflow, key);
                if (schema === undefined || !this._executePermission(workflow, schema, roles)) { continue; }
                const description = this._nonEmpty(config.description) ?? this._nonEmpty(workflow.description);
                const icon = this._nonEmpty(config.icon) ?? this._nonEmpty(workflow.values.icon);
                const group = this._nonEmpty(config.group);
                const weight = typeof config.weight === "number" && Number.isFinite(config.weight) ? config.weight : 0;
                data.push({
                    workflow: workflow._hid.toString(),
                    ...(key ? { trigger: key } : {}),
                    label: this._nonEmpty(node.label) ?? workflow.label,
                    ...(description ? { description } : {}),
                    ...(icon ? { icon } : {}),
                    ...more,
                    ...(group ? { group } : {}),
                    weight,
                } as T);
            }
        }
        // Ungrouped entries first; groups by their lowest weight, then by name; inside a group by
        // weight, then by label. The phone and the list of workflow actions keep this order.
        const groupWeight = new Map<string, number>();
        for (const entry of data) {
            if (entry.group === undefined) { continue; }
            const weight = entry.weight ?? 0;
            groupWeight.set(entry.group, Math.min(groupWeight.get(entry.group) ?? weight, weight));
        }
        data.sort((a, b) => {
            if (a.group !== b.group) {
                if (a.group === undefined) { return -1; }
                if (b.group === undefined) { return 1; }
                const byWeight = (groupWeight.get(a.group) ?? 0) - (groupWeight.get(b.group) ?? 0);
                return byWeight !== 0 ? byWeight : a.group.localeCompare(b.group);
            }
            const byWeight = (a.weight ?? 0) - (b.weight ?? 0);
            return byWeight !== 0 ? byWeight : a.label.localeCompare(b.label);
        });
        return data;
    }

    /** Whether POST /:id/trigger with this source and key selects exactly this trigger node. */
    private _startsNode(workflow: Workflow, source: "mobile" | "menu", nodeId: string, key: string | undefined): boolean {
        try {
            return WorkflowTriggerService.getInstance().selectExternalTriggerNode(workflow, source, key).id === nodeId;
        } catch {
            return false;
        }
    }

    /** A trimmed non-empty string, undefined otherwise. */
    private _nonEmpty(value: unknown): string | undefined {
        if (typeof value !== "string") { return undefined; }
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : undefined;
    }

    // ── Job administration ─────────────────────────────────────────────
    // Jobs are runtime state of the admin-only workflow domain: reading
    // shares the Workflow read permission, cancelling and resolving the
    // update permission.

    /** The waitState correlation token is the resume gate — it must never
     *  leave the engine, not even towards admins reading job traces. Shared
     *  with the live SharedDocument projection (jobProjection.ts). */
    private _sanitizeJob(job: IWorkflowJobRecord): IWorkflowJobRecord {
        return sanitizeJobRecord(job);
    }

    public async getJobs(user: User, filter?: { workflowHid?: string; status?: JobStatus }, limit?: number): Promise<IListResponse<IWorkflowJobRecord>> {
        await this._checkConfig(user, "read");
        const jobs = await JobStore.getInstance().list({
            ...(filter?.workflowHid ? { workflowHid: filter.workflowHid } : {}),
            ...(filter?.status ? { status: filter.status } : {}),
        }, limit);
        const data = jobs.map(job => this._sanitizeJob(job));
        return { data, length: data.length };
    }

    public async getJobById(user: User, id: string): Promise<IWorkflowJobRecord | undefined> {
        await this._checkConfig(user, "read");
        const job = await JobStore.getInstance().getById(id);
        return job ? this._sanitizeJob(job) : undefined;
    }

    public async cancelJob(user: User, id: string): Promise<{ cancelled: boolean }> {
        await this._checkConfig(user, "update");
        const cancelled = await JobStore.getInstance().requestCancel(id);
        if (cancelled) {
            // Cascade: a cancelled job never consumes a submission again, so
            // its open user tasks leave the assignees' inboxes. Running jobs
            // cancel between nodes — the engine cascades again there
            // (idempotent, only still-open tasks are touched).
            await WorkflowTaskService.getInstance().cancelForJob(id);
            // Pending/suspended jobs transition terminally without a runner —
            // mirror the new state into the live document. Guarded: without
            // an observer even the re-read would be wasted work.
            if (JobDocumentService.getInstance().isObserved(id)) {
                const updated = await JobStore.getInstance().getById(id);
                if (updated) { JobDocumentService.getInstance().publish(updated); }
            }
        }
        return { cancelled };
    }

    /**
     * An admin checked the records a job left behind when its undo failed
     * (compensationIncomplete): the job stops blocking its once-per-record
     * trigger. `resolved: false` when the job has nothing (left) to resolve.
     */
    public async resolveJob(user: User, id: string): Promise<{ resolved: boolean }> {
        await this._checkConfig(user, "update");
        const resolved = await JobStore.getInstance().resolveCompensation(id, user._hid.toString());
        if (resolved) {
            const job = await JobStore.getInstance().getById(id);
            SystemLogMessageService.getInstance().log({
                message: `Workflow "${job?.workflowName ?? ""}": the leftovers of job ${id} were resolved — the workflow can run again for its record`,
                variant: "info",
                source: "server",
                details: `job ${id} resolved by ${user._hid.toString()}`,
            });
            if (job && JobDocumentService.getInstance().isObserved(id)) { JobDocumentService.getInstance().publish(job); }
        }
        return { resolved };
    }

    /**
     * Join the live SharedDocument projection of a job (socket namespace
     * `/workflowJob/<jobId>`). Gated by the Workflow read permission — the
     * same gate as the REST trace. Hydrates the lazily created instance from
     * the store (MongoDB stays the source of truth); subsequent engine
     * progress arrives via JobDocumentService.publish.
     */
    public async joinJobDocument(user: User, jobId: string): Promise<{ room: WorkflowJobDocument; userDoc: SharedDocumentUser }> {
        // Workflow read (admin trace) OR the per-workflow execute permission:
        // whoever may press a trigger button may watch the status of the
        // workflow's jobs (the button's run feedback).
        try {
            await this._checkConfig(user, "read");
        } catch (readError) {
            const preflight = await JobStore.getInstance().getById(jobId);
            const workflow = preflight
                ? WorkflowConfigService.getInstance().getWorkflowById(preflight.workflowHid)
                : undefined;
            if (!workflow) { throw readError; }
            // Check with the key of the trigger that fired THIS job (first
            // seeded run) — a base grant passes via the prefix chain, a
            // key-scoped grant exactly for its trigger's jobs.
            const triggerNode = workflow.nodes.find(n => n.id === preflight?.nodeRuns[0]?.nodeId);
            await this._checkExecute(user, workflow, triggerNode ? this._nodeKey(triggerNode) : undefined);
        }
        // Join-race order matters: create the instance FIRST, then read the
        // store. The reverse (read, then create) has a gap in which an engine
        // publish is still a no-op (no instance yet) although the read
        // already returned the older state — a job finishing in that gap
        // would leave the seeded document stale forever.
        const app = JobDocumentService.getInstance();
        const preExisting = app.isObserved(jobId);
        const room = app.getOrCreate(jobId);
        const job = await JobStore.getInstance().getById(jobId);
        if (!job) {
            // Drop the just-created empty instance again — but never one that
            // other observers already keep alive.
            if (!preExisting) { room.delete(); }
            throw new Error(`Job ${jobId} not found`);
        }
        // First observer: seed the document. setInitialDocument no-ops when
        // the room is already hydrated (kept fresh by publish since); the
        // closing publish converges the hydrated case onto the fresh read —
        // together they make the join race-free in both directions.
        room.setInitialDocument(projectJobDocument(job));
        app.publish(job);
        const userDoc = await room.join(user);
        return { room, userDoc };
    }

    /**
     * Generic resume channel for external callbacks. It wakes a suspended
     * job when the given correlation token matches its wait state.
     * There is no permission check on purpose. The route needs an api key or a
     * JWT, and the token is the gate. Callers hold a token, not a workflow permission.
     */
    public async resumeJob(_user: User, id: string, args: { token?: string; payload?: Record<string, unknown> }): Promise<{ resumed: boolean }> {
        const resumed = await JobStore.getInstance().resume(id, { token: args.token, payload: args.payload ?? {} });
        if (resumed) {
            RunnerHost.getInstance().poke();
            // Mirror the suspended → pending transition into the live
            // document right away — the engine only publishes again once a
            // runner claims the job. Guarded: without an observer even the
            // re-read would be wasted work.
            if (JobDocumentService.getInstance().isObserved(id)) {
                const updated = await JobStore.getInstance().getById(id);
                if (updated) { JobDocumentService.getInstance().publish(updated); }
            }
        }
        return { resumed };
    }

    /**
     * Start a workflow via one of its external triggers (manual REST call,
     * menu action button, phone card, scanned herp code). Gated by the
     * per-trigger execute permission chain (see _checkExecute) — separate
     * from the admin-only config permissions, so a role can be allowed to
     * press the button without seeing the configs. The gate runs BEFORE the
     * payload is validated (WorkflowTriggerService.triggerExternal). Errors:
     * unknown workflow or trigger key 404, no permission 403, disabled
     * workflow 409, invalid scan payload 400.
     */
    public async triggerWorkflow(
        id: string,
        data: Record<string, unknown> | undefined,
        user: User,
        tenant?: string,
        trigger?: string,
        options?: { source?: ExternalTriggerSource; contentId?: string },
    ): Promise<{ jobId?: string; dropped: boolean }> {
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(id);
        if (!workflow) { throw new NotFoundError({ message: `Workflow ${id} not found` }); }
        const source = options?.source ?? "manual";
        const node = WorkflowTriggerService.getInstance().selectExternalTriggerNode(workflow, source, trigger);
        await this._checkExecute(user, workflow, this._nodeKey(node));

        const job = await WorkflowTriggerService.getInstance().triggerExternal({
            workflow,
            source,
            userHid: user._hid.toString(),
            data,
            tenant,
            triggerKey: trigger,
            contentId: options?.contentId,
        });
        return { jobId: job?._id, dropped: job === undefined };
    }

    /**
     * Metadata a trigger button needs BEFORE firing: whether the selected
     * trigger exists, its entity gate, and — for once-per-record triggers
     * with a passed record — whether it already ran. Gated by the execute
     * permission (not config read) — exactly the audience that may press
     * the button.
     */
    public async getTriggerInfo(
        id: string,
        user: User,
        args: { source: ExternalTriggerSource; trigger?: string; contentId?: string },
    ): Promise<{ disabled: boolean; gate?: { bundle?: string; entity?: string }; alreadyRan?: boolean }> {
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(id);
        if (!workflow) { throw new NotFoundError({ message: `Workflow ${id} not found` }); }
        const node = WorkflowTriggerService.getInstance().selectExternalTriggerNode(
            workflow, args.source, args.trigger,
        );
        await this._checkExecute(user, workflow, this._nodeKey(node));

        const config = (node.config ?? {}) as { bundle?: string; entity?: string; once?: unknown };
        const bundle = (config.bundle ?? "").trim();
        const entity = (config.entity ?? "").trim();
        const alreadyRan = config.once === true && args.contentId
            ? await WorkflowTriggerService.getInstance().hasAlreadyRun(workflow, node, args.contentId)
            : undefined;
        return {
            disabled: workflow.disabled === true,
            ...(bundle || entity ? { gate: { ...(bundle ? { bundle } : {}), ...(entity ? { entity } : {}) } } : {}),
            ...(alreadyRan !== undefined ? { alreadyRan } : {}),
        };
    }

    /** The trigger node's configured key (trimmed), undefined when none. */
    private _nodeKey(node: { config?: Record<string, unknown> }): string | undefined {
        const raw = (node.config ?? {}).key;
        const key = typeof raw === "string" ? raw.trim() : "";
        return key.length > 0 ? key : undefined;
    }

    /**
     * Per-trigger execute permission chain: the check runs against
     * `Workflow__<bundle>__<name>__<triggerKey>` (without the key segment
     * for keyless triggers). Grants match as a prefix chain — a role
     * granted `Workflow__<bundle>__<name>` may fire EVERY trigger of the
     * workflow, a grant including the key segment only that one trigger.
     */
    private async _checkExecute(user: User, workflow: Workflow, triggerKey?: string): Promise<void> {
        const schema = this._executeSchema(workflow, triggerKey);
        if (schema === undefined) { throw new Error(`Bundle ${workflow.bundle} of workflow ${workflow.name} not found`); }
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(this._createExecutePermission(workflow, schema), roles);
    }

    /** Synchronous variant of _checkExecute for lists: roles loaded once by
     *  the caller, no throw. */
    private _executePermission(workflow: Workflow, schema: string, roles: Array<Role>): boolean {
        return PermissionService.getInstance().permission(this._createExecutePermission(workflow, schema), roles).hasAccess();
    }

    private _createExecutePermission(workflow: Workflow, schema: string): Permission {
        return PermissionService.getInstance().createPermission({
            label: `Permission to execute the workflow ${workflow.name}`,
            type: "allow",
            schema,
            actions: ["execute"],
        });
    }

    /** The execute permission schema of a workflow trigger
     *  (`Workflow__<bundle>__<name>[__<triggerKey>]`); undefined when the
     *  workflow's bundle does not resolve. */
    private _executeSchema(workflow: Workflow, triggerKey?: string): string | undefined {
        const bundle = BundleService.getInstance().getBundleById(workflow.bundle.toString());
        if (!bundle) { return undefined; }
        return `${WORKFLOW_SCHEMA}__${bundle.name}__${workflow.name}${triggerKey ? `__${triggerKey}` : ""}`;
    }
}

export default WorkflowResolver;
