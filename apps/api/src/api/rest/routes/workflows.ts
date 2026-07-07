import type { FastifyInstance } from "fastify";
import type { IWorkflow } from "../../../system/workflows/Workflow.js";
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
