import type { FastifyInstance } from 'fastify';
import WorkflowResolver from '../../../resolvers/WorkflowResolver.js';
import { buildQueryParameters } from '../../../system/utils/query/QueryUtils.js';

export function routeWorkflows(fastify: FastifyInstance) {
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/workflows',
        schema: {
            description: 'Get a list of all workflows',
            tags: ['workflows'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            querystring: {
                type: 'object',
                properties: {
                    limit: { type: "number" },
                    skip: { type: "number" },
                    sort: { type: "string" },
                    filter: { type: "string" },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const queryParams = buildQueryParameters({
                limit: request.query.limit,
                skip: request.query.skip,
                sort: request.query.sort,
                filter: request.query.filter,
            });
            const workflows = await WorkflowResolver.getInstance().getWorkflows({
                user: request.User,
                ...queryParams,   
            });
            reply.status(200).send({
                data: workflows.data,
                length: workflows.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        },
    });

    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/workflows/:id',
        schema: {
            description: 'Get a workflow by id',
            tags: ['workflows'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string"}
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const workflow = await WorkflowResolver.getInstance().getWorkflowById(request.params.id, request.User);
            reply.status(200).send(workflow);
        }
    });


    fastify.route({
        method: 'GET',
        url: '/api/workflows/schema',
        schema: {
            tags: ['workflows'],
            description: 'Get workflow schema',
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const workflowSchema = await WorkflowResolver.getInstance().getWorkflowSchema(request.User);
            reply.status(200).send(workflowSchema);
        }
    });
    
}
