import type { FastifyInstance } from "fastify";
import type { IWorkflow } from "../../../system/workflows/Workflow.js";
import type { JobStatus } from "../../../system/workflows/engine/types.js";
import type { WorkflowTaskStatus } from "../../../system/workflows/tasks/WorkflowTaskService.js";
import type { ExternalTriggerSource } from "../../../system/workflows/engine/WorkflowTriggerService.js";
import { EXTERNAL_TRIGGER_NODE_TYPES } from "../../../system/workflows/engine/WorkflowTriggerService.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";
import WorkflowTaskResolver from "../../../resolvers/WorkflowTaskResolver.js";
import { WORKFLOW_JOB_STATUSES, WORKFLOW_TASK_FILE_MAX_BYTES } from "herp-types";
import { requireFile } from "../general/multipart.js";
import { setFileSafetyHeaders } from "../general/fileHeaders.js";

/**
 * @file REST routes of workflows: configuration CRUD, node types, the phone app's mobile trigger
 * cards, user tasks (inbox, task, submit, cancel, task files), jobs (the run list and its counts per
 * status, trace, cancel, resolve, resume) and external starts
 * (`POST /api/workflows/:id/trigger` for manual, menu, mobile and scan sources). Routes only call
 * the workflow resolvers.
 */

/**
 * Workflow configuration CRUD on /api/workflows (gated by Workflow
 * permissions, persisted via migration). Job/trigger endpoints belong to the
 * workflow engine and are not part of this route.
 */
export function routeWorkflows(fastify: FastifyInstance) {

    /** The `source` enum of the trigger routes: every external trigger source. */
    const triggerSources = Object.keys(EXTERNAL_TRIGGER_NODE_TYPES);

    fastify.route<{ Querystring: { filter?: string; q?: string } }>({
        method: "GET",
        url: "/api/workflows",
        schema: {
            description: "List workflow configurations, filterable via the generic herp filter",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            querystring: {
                type: "object",
                properties: { filter: { type: "string" }, q: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const filter = request.query.filter ? JSON.parse(request.query.filter) : undefined;
            const data = await WorkflowResolver.getInstance().getWorkflows(request.User, filter, request.query.q?.trim() || undefined);
            reply.status(200).send(data);
        },
    });

    // ── Designer support (static routes before /:id) ───────────────────

    fastify.route({
        method: "GET",
        url: "/api/workflows/nodeTypes",
        schema: {
            description: "List the registered workflow node types (designer palette)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().getNodeTypes(request.User);
            reply.status(200).send(data);
        },
    });

    // ── Phone home screen (static route before /:id) ───────────────────
    // Self-scoped in WorkflowResolver: only the mobile triggers the caller
    // may execute; no config permission involved.

    fastify.route({
        method: "GET",
        url: "/api/workflows/mobile-triggers",
        schema: {
            description: "List the mobile triggers the caller may execute (phone home-screen cards)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().getMobileTriggers(request.User);
            reply.status(200).send(data);
        },
    });

    // ── Workflow actions of an entity (static route before /:id) ───────
    // Self-scoped in WorkflowResolver: only the menu triggers of the entity
    // the caller may execute; no config permission involved.

    fastify.route<{ Querystring: { bundle?: string; entity: string } }>({
        method: "GET",
        url: "/api/workflows/menu-triggers",
        schema: {
            description: "List the menu triggers of an entity the caller may execute (the workflow actions of its records)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            querystring: {
                type: "object",
                properties: {
                    // Names, as a trigger's entity gate stores them.
                    bundle: { type: "string" },
                    entity: { type: "string", minLength: 1 },
                },
                required: ["entity"],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().getMenuTriggers(request.User, {
                bundle: request.query.bundle,
                entity: request.query.entity,
            });
            reply.status(200).send(data);
        },
    });

    // ── User task inbox (static routes before /:id) ────────────────────
    // Self-scoped in WorkflowTaskResolver (assigneeRole ∈ caller's roles);
    // no global permission gates the inbox.

    fastify.route<{ Querystring: { status?: WorkflowTaskStatus } }>({
        method: "GET",
        url: "/api/workflows/tasks",
        schema: {
            description: "List the caller's workflow task inbox (assigned via roles, default open)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            querystring: {
                type: "object",
                properties: { status: { type: "string", enum: ["open", "done", "cancelled"] } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await WorkflowTaskResolver.getInstance().getMyTasks({
                user: request.User,
                status: request.query.status,
            });
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { taskId: string } }>({
        method: "GET",
        url: "/api/workflows/tasks/:taskId",
        schema: {
            description: "Get a workflow task by id (assignees only)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { taskId: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await WorkflowTaskResolver.getInstance().getTaskById({ user: request.User, id: request.params.taskId });
            if (!data) { return reply.status(404).send({ error: `Task ${request.params.taskId} not found` }); }
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { taskId: string }, Body: { values: Record<string, unknown>, button?: string } }>({
        method: "POST",
        url: "/api/workflows/tasks/:taskId/submit",
        schema: {
            description: "Submit a workflow task's form values and wake the waiting job",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { taskId: { type: "string" } }, additionalProperties: false },
            body: {
                type: "object",
                properties: {
                    values: { type: "object", additionalProperties: true },
                    button: { type: "string" },
                },
                required: ["values"],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const result = await WorkflowTaskResolver.getInstance().submitTask({
                user: request.User,
                id: request.params.taskId,
                values: request.body.values,
                button: request.body.button,
                // Time values without a zone get the zone of this tenant
                tenant: request.tenant,
            });
            reply.status(200).send(result);
        },
    });

    fastify.route<{ Params: { taskId: string } }>({
        method: "POST",
        url: "/api/workflows/tasks/:taskId/cancel",
        schema: {
            description: "Cancel an open workflow task its workflow marks cancellable — this cancels the whole run",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { taskId: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const result = await WorkflowTaskResolver.getInstance().cancelTask({ user: request.User, id: request.params.taskId });
            reply.status(200).send(result);
        },
    });

    // ── Files of a task that takes files (assignees only, resolver-gated) ──

    fastify.route<{ Params: { taskId: string } }>({
        method: "POST",
        url: "/api/workflows/tasks/:taskId/files",
        schema: {
            description: "Upload a file to an open workflow task that takes files (multipart: file)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { taskId: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            // Transport cap one byte above the ceiling and no limit error: a longer stream is cut
            // there, and the stored size above every intake's maxBytes is refused by the task.
            const file = await requireFile(request, {
                limits: { files: 1, fileSize: WORKFLOW_TASK_FILE_MAX_BYTES + 1 },
                throwFileSizeLimit: false,
            });
            const data = await WorkflowTaskResolver.getInstance().uploadTaskFile({
                user: request.User,
                taskId: request.params.taskId,
                data: file.file,
                filename: file.filename,
                contentType: file.mimetype,
            });
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { taskId: string; fileId: string } }>({
        method: "DELETE",
        url: "/api/workflows/tasks/:taskId/files/:fileId",
        schema: {
            description: "Remove a file from an open workflow task",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { taskId: { type: "string" }, fileId: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await WorkflowTaskResolver.getInstance().removeTaskFile({
                user: request.User,
                taskId: request.params.taskId,
                fileId: request.params.fileId,
            });
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { taskId: string; fileId: string } }>({
        method: "GET",
        url: "/api/workflows/tasks/:taskId/files/:fileId",
        schema: {
            description: "Read a file uploaded to a workflow task (inline; media-cookie readable for <img>)",
            tags: ["workflows"],
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { taskId: { type: "string" }, fileId: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const file = await WorkflowTaskResolver.getInstance().getTaskFile({
                user: request.User,
                taskId: request.params.taskId,
                fileId: request.params.fileId,
            });
            reply.header("content-length", file.size);
            reply.header("content-disposition", `inline; filename="${encodeURIComponent(file.filename)}"`);
            reply.header("cache-control", "private, no-store");
            // The type is the uploader's claim (checked against the task's intake): served as one
            // well-formed type, never sniffed, and sandboxed.
            setFileSafetyHeaders(reply, file.contentType);
            // Async-handler contract: return the reply after send(), or the stream is cut off.
            return reply.status(200).send(file.stream);
        },
    });

    // ── Job administration (static routes before /:id) ─────────────────

    fastify.route<{ Querystring: { workflowHid?: string; status?: string; limit?: number; skip?: number } }>({
        method: "GET",
        url: "/api/workflows/jobs",
        schema: {
            description: "List workflow jobs as summaries (newest first, without trace and context). `length` is the number of all matching jobs",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            querystring: {
                type: "object",
                properties: {
                    workflowHid: { type: "string" },
                    status: { type: "string", enum: [...WORKFLOW_JOB_STATUSES] },
                    limit: { type: "integer", minimum: 1, maximum: 200 },
                    skip: { type: "integer", minimum: 0 },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const { workflowHid, status, limit, skip } = request.query;
            const data = await WorkflowResolver.getInstance().getJobs(
                request.User,
                { workflowHid, status: status as JobStatus | undefined },
                { limit, skip },
            );
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Querystring: { workflowHid?: string } }>({
        method: "GET",
        url: "/api/workflows/jobs/counts",
        schema: {
            description: "How many workflow jobs have each status, of all workflows or of one",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            querystring: {
                type: "object",
                properties: { workflowHid: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().getJobCounts(request.User, { workflowHid: request.query.workflowHid });
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { jobId: string } }>({
        method: "GET",
        url: "/api/workflows/jobs/:jobId",
        schema: {
            description: "Get a workflow job by id (full trace)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { jobId: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().getJobById(request.User, request.params.jobId);
            if (!data) { return reply.status(404).send({ error: `Job ${request.params.jobId} not found` }); }
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { jobId: string } }>({
        method: "POST",
        url: "/api/workflows/jobs/:jobId/cancel",
        schema: {
            description: "Cancel a workflow job (running jobs stop between nodes)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { jobId: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().cancelJob(request.User, request.params.jobId);
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { jobId: string } }>({
        method: "POST",
        url: "/api/workflows/jobs/:jobId/resolve",
        schema: {
            description: "Mark the records a failed workflow job left behind (its undo failed) as checked, so its once-per-record trigger can run again",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { jobId: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().resolveJob(request.User, request.params.jobId);
            reply.status(200).send(data);
        },
    });

    // Generic resume channel for external callbacks. The route needs an api key
    // or a JWT, but the correlation token is the real gate. `resumed: false` covers
    // both "unknown or not suspended" and "wrong token", so it does not tell which
    // one it was.
    fastify.route<{ Params: { jobId: string }, Body: { token: string; payload?: Record<string, unknown> } }>({
        method: "POST",
        url: "/api/workflows/jobs/:jobId/resume",
        schema: {
            description: "Resume a suspended workflow job with its correlation token",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { jobId: { type: "string" } }, additionalProperties: false },
            body: {
                type: "object",
                properties: {
                    token: { type: "string" },
                    payload: { type: "object", additionalProperties: true },
                },
                required: ["token"],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const result = await WorkflowResolver.getInstance().resumeJob(request.User, request.params.jobId, {
                token: request.body.token,
                payload: request.body.payload,
            });
            reply.status(200).send(result);
        },
    });

    // Config schema for the create/edit form (static route before :id).
    fastify.route({
        method: "GET",
        url: "/api/workflows/schema",
        schema: {
            description: "Get the workflow configuration schema",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().getWorkflowSchema(request.User);
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: "GET",
        url: "/api/workflows/:id",
        schema: {
            description: "Get a workflow configuration by id",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().getWorkflowById(request.User, request.params.id);
            if (!data) { return reply.status(404).send({ error: `Workflow ${request.params.id} not found` }); }
            reply.status(200).send(data);
        },
    });

    fastify.route({
        method: "POST",
        url: "/api/workflows",
        schema: {
            description: "Create a workflow configuration",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().createWorkflow(
                { ...(request.body as IWorkflow), type: "workflow" },
                request.User,
                "rest-api",
            );
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: "PUT",
        url: "/api/workflows/:id",
        schema: {
            description: "Update a workflow configuration",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().updateWorkflow(
                request.params.id,
                request.body as Partial<IWorkflow>,
                request.User,
                "rest-api",
            );
            reply.status(200).send(data);
        },
    });

    // External trigger: start a job through the workflow's manual, menu,
    // mobile or scan trigger node. Gated by the per-workflow execute
    // permission, not the config permissions. A scan start validates `data`
    // against the scan trigger's payload schema.
    fastify.route<{ Params: { id: string }, Body: { data?: Record<string, unknown>; trigger?: string; source?: ExternalTriggerSource; contentId?: string } | null }>({
        method: "POST",
        url: "/api/workflows/:id/trigger",
        schema: {
            description: "Start a workflow via an external trigger (manual REST call, menu action button, phone card or scanned herp code)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
            body: {
                type: ["object", "null"],
                properties: {
                    data: { type: "object", additionalProperties: true },
                    // Selects one of several trigger nodes of the source's
                    // type by its configured key; omissible with exactly one.
                    trigger: { type: "string" },
                    // Trigger source; default "manual". "menu" additionally
                    // accepts the open record and enforces the entity gate.
                    source: { type: "string", enum: triggerSources },
                    contentId: { type: "string" },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const result = await WorkflowResolver.getInstance().triggerWorkflow(
                request.params.id,
                request.body?.data,
                request.User,
                request.tenant,
                request.body?.trigger,
                { source: request.body?.source, contentId: request.body?.contentId },
            );
            reply.status(200).send(result);
        },
    });

    // Trigger metadata a button needs BEFORE firing (existence, entity
    // gate, disabled flag). Same execute-permission gate as the trigger.
    fastify.route<{ Params: { id: string }, Querystring: { source?: ExternalTriggerSource; trigger?: string; contentId?: string } }>({
        method: "GET",
        url: "/api/workflows/:id/trigger-info",
        schema: {
            description: "Metadata of an external trigger (entity gate, disabled flag, once-per-record state)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
            querystring: {
                type: "object",
                properties: {
                    source: { type: "string", enum: triggerSources },
                    trigger: { type: "string" },
                    // Record of the button's context — answers `alreadyRan`
                    // for once-per-record triggers.
                    contentId: { type: "string" },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await WorkflowResolver.getInstance().getTriggerInfo(request.params.id, request.User, {
                source: request.query.source ?? "menu",
                trigger: request.query.trigger,
                contentId: request.query.contentId,
            });
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: "DELETE",
        url: "/api/workflows/:id",
        schema: {
            description: "Delete a workflow configuration",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            await WorkflowResolver.getInstance().deleteWorkflow(request.params.id, request.User, "rest-api");
            reply.status(200).send({ deleted: true });
        },
    });
}
