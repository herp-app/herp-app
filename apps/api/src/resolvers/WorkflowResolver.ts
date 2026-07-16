import type { IWorkflow } from "../system/workflows/Workflow.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import FilterService from "../system/filters/FilterService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import SchemaService from "../system/schemas/SchemaService.js";
import WorkflowSchema from "../system/workflows/WorkflowSchema.js";
import WorkflowConfigService from "../system/workflows/WorkflowConfigService.js";
import WorkflowTriggerService from "../system/workflows/engine/WorkflowTriggerService.js";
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
import { populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import User from "../system/user/User.js";

const WORKFLOW_SCHEMA = "Workflow";

/**
 * Resolver for workflow configurations: CRUD on workflow documents, gated by
 * the `Workflow` permission (read/create/update/delete) and persisted via
 * migration through WorkflowConfigService.
 *
 * Job execution (trigger/claim/run) is the engine's concern and gets its own
 * resolver; this one only owns the config documents.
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

    public async getWorkflows(user: User, filter?: IFilter<IWorkflow>): Promise<IListResponse<IWorkflow>> {
        await this._checkConfig(user, "read");
        const built = filter
            ? FilterService.getInstance().getFilterSchema(new WorkflowSchema()).build(filter)
            : undefined;
        const data = WorkflowConfigService.getInstance().getWorkflows({ filter: built }).data.map(w => w.cloneValues());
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
        return created.cloneValues();
    }

    public async updateWorkflow(id: string, workflow: Partial<IWorkflow>, user: User, source = "rest-api"): Promise<IWorkflow> {
        await this._checkConfig(user, "update");
        const existing = WorkflowConfigService.getInstance().getWorkflowById(id);
        if (!existing) throw new Error(`Workflow ${id} not found`);
        const schema = SchemaService.getInstance().getSchema("workflow");
        const toUpdate = schema.build({ ...existing.values, ...workflow } as IWorkflow, existing.values);
        const updated = await WorkflowConfigService.getInstance().updateWorkflow(id, toUpdate.values as IWorkflow, source);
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

    /** Node type descriptors for the designer palette and forms. */
    public async getNodeTypes(user: User): Promise<IListResponse<INodeTypeDescriptor>> {
        await this._checkConfig(user, "read");
        const data = NodeTypeService.getInstance().getNodeTypeDescriptors();
        return { data, length: data.length };
    }

    // ── Job administration ─────────────────────────────────────────────
    // Jobs are runtime state of the admin-only workflow domain: reading
    // shares the Workflow read permission, cancelling the update permission.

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
                if (updated) JobDocumentService.getInstance().publish(updated);
            }
        }
        return { cancelled };
    }

    /**
     * Join the live SharedDocument projection of a job (socket namespace
     * `/workflowJob/<jobId>`). Gated by the Workflow read permission — the
     * same gate as the REST trace. Hydrates the lazily created instance from
     * the store (MongoDB stays the source of truth); subsequent engine
     * progress arrives via JobDocumentService.publish.
     */
    public async joinJobDocument(user: User, jobId: string): Promise<{ room: WorkflowJobDocument; userDoc: SharedDocumentUser }> {
        await this._checkConfig(user, "read");
        // Join-race order matters: create the instance FIRST, then read the
        // store. The reverse (read, then create) has a gap in which an engine
        // publish is still a no-op (no instance yet) although the read
        // already returned the older state — a job finishing in that gap
        // would leave the seeded document stale forever.
        const service = JobDocumentService.getInstance();
        const preExisting = service.isObserved(jobId);
        const room = service.getOrCreate(jobId);
        const job = await JobStore.getInstance().getById(jobId);
        if (!job) {
            // Drop the just-created empty instance again — but never one that
            // other observers already keep alive.
            if (!preExisting) room.delete();
            throw new Error(`Job ${jobId} not found`);
        }
        // First observer: seed the document. setInitialDocument no-ops when
        // the room is already hydrated (kept fresh by publish since); the
        // closing publish converges the hydrated case onto the fresh read —
        // together they make the join race-free in both directions.
        room.setInitialDocument(projectJobDocument(job));
        service.publish(job);
        const userDoc = await room.join(user);
        return { room, userDoc };
    }

    /**
     * Generic resume channel (external callbacks, Phase 5): wakes a suspended
     * job when the presented correlation token matches its wait state.
     * Deliberately no permission check — the route is authenticated and the
     * token is the gate (callers hold a token, not a workflow permission).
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
                if (updated) JobDocumentService.getInstance().publish(updated);
            }
        }
        return { resumed };
    }

    /**
     * Start a workflow via its manual trigger. Gated by a per-workflow
     * execute permission (`Workflow__<bundle>__<name>`, plan decision #5) —
     * separate from the admin-only config permissions, so a role can be
     * allowed to press the button without seeing the configs.
     */
    public async triggerWorkflow(id: string, data: Record<string, unknown> | undefined, user: User, tenant?: string, trigger?: string): Promise<{ jobId?: string; dropped: boolean }> {
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(id);
        if (!workflow) throw new Error(`Workflow ${id} not found`);

        const bundle = BundleService.getInstance().getBundleById(workflow.bundle.toString());
        if (!bundle) throw new Error(`Bundle ${workflow.bundle} of workflow ${workflow.name} not found`);
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(
            PermissionService.getInstance().createPermission({
                label: `Permission to execute the workflow ${workflow.name}`,
                type: "allow",
                schema: `Workflow__${bundle.name}__${workflow.name}`,
                actions: ["execute"],
            }),
            roles,
        );

        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow,
            userHid: user._hid.toString(),
            data,
            tenant,
            triggerKey: trigger,
        });
        return { jobId: job?._id, dropped: job === undefined };
    }
}

export default WorkflowResolver;
