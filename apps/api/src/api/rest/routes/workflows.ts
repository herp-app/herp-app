import type { FastifyInstance } from "fastify";
import type { IWorkflow } from "../../../system/workflows/Workflow.js";
import type { JobStatus } from "../../../system/workflows/engine/types.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";

/**
 * Workflow configuration CRUD on /api/workflows (gated by Workflow
 * permissions, persisted via migration). Job/trigger endpoints belong to the
 * workflow engine and are not part of this route.
 */
export function routeWorkflows(fastify: FastifyInstance) {

    fastify.route<{ Querystring: { filter?: string } }>({
        method: "GET",
        url: "/api/workflows",
        schema: {
            description: "List workflow configurations, filterable via the generic herp filter",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            querystring: {
                type: "object",
                properties: { filter: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const filter = request.query.filter ? JSON.parse(request.query.filter) : undefined;
            const data = await WorkflowResolver.getInstance().getWorkflows(request.User, filter);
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

    // ── Job administration (static routes before /:id) ─────────────────

    fastify.route<{ Querystring: { workflowHid?: string; status?: string; limit?: number } }>({
        method: "GET",
        url: "/api/workflows/jobs",
        schema: {
            description: "List workflow jobs (newest first)",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            querystring: {
                type: "object",
                properties: {
                    workflowHid: { type: "string" },
                    status: { type: "string", enum: ["pending", "running", "suspended", "done", "failed", "cancelled"] },
                    limit: { type: "integer", minimum: 1, maximum: 200 },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const { workflowHid, status, limit } = request.query;
            const data = await WorkflowResolver.getInstance().getJobs(
                request.User,
                { workflowHid, status: status as JobStatus | undefined },
                limit,
            );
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
            if (!data) return reply.status(404).send({ error: `Job ${request.params.jobId} not found` });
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
            if (!data) return reply.status(404).send({ error: `Workflow ${request.params.id} not found` });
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

    // Manual trigger: start a job through the workflow's manual trigger
    // node. Gated by the per-workflow execute permission, not the config
    // permissions.
    fastify.route<{ Params: { id: string }, Body: { data?: Record<string, unknown> } | null }>({
        method: "POST",
        url: "/api/workflows/:id/trigger",
        schema: {
            description: "Start a workflow via its manual trigger",
            tags: ["workflows"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
            body: {
                type: ["object", "null"],
                properties: { data: { type: "object", additionalProperties: true } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const result = await WorkflowResolver.getInstance().triggerWorkflow(
                request.params.id,
                request.body?.data,
                request.User,
                request.tenant,
            );
            reply.status(200).send(result);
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
