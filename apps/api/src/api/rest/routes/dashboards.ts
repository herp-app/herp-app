import type { FastifyInstance } from "fastify";
import type { IDashboard } from "../../../system/dashboards/Dashboard.js";
import DashboardResolver from "../../../resolvers/DashboardResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

export function routeDashboards(fastify: FastifyInstance) {


    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/dashboards',
        schema: {
            description: 'Get all dashboards',
            tags: ['dashboards'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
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

            const dashboards = await DashboardResolver.getInstance().getDashboards({
                user: request.User,
                ...queryParams,
            });

            reply.status(200).send({
                data: dashboards.data,
                length: dashboards.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/dashboards/:id',
        schema: {
            description: 'Get a dashboard by id',
            tags: ['dashboards'],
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
            const dashboard = await DashboardResolver.getInstance().getDashboardById(request.params.id, request.User);
            reply.status(200).send(dashboard);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/dashboards',
        schema: {
            description: 'Create a dashboard',
            tags: ['dashboards'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const dashboard = await DashboardResolver.getInstance().createDashboard({...request.body as IDashboard, type: "dashboard"}, request.User, 'rest-api');
            reply.status(200).send(dashboard);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/dashboards/:id',
        schema: {
            description: 'Update a dashboard',
            tags: ['dashboards'],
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
            if (request.params.id) {
                const dashboard = await DashboardResolver.getInstance().updateDashboard(request.params.id, request.body as Partial<IDashboard>, request.User, 'rest-api');
                reply.status(200).send(dashboard);
            }
        }
    });


    fastify.route({
        method: 'GET',
        url: '/api/dashboards/schema',
        schema: {
            description: 'Get dashboard schema',
            tags: ['dashboards'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
        },
        handler: async function (request, reply) {
            const dashboardSchema = await DashboardResolver.getInstance().getDashboardSchema(request.User);
            reply.status(200).send(dashboardSchema);
        }
    });


}
