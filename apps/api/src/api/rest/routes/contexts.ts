import type { FastifyInstance } from "fastify";
import type { IContextData } from "../../../system/contexts/Context.js";
import ContextResolver from "../../../resolvers/ContextResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

export function routeContexts(fastify: FastifyInstance) {


    // Login
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/contexts',
        schema: {
            description: 'Get all contexts of the requesting user',
            tags: ['contexts'],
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

            const entities = await ContextResolver.getInstance().getContexts({
                user: request.User,
                ...queryParams,
            });

            reply.status(200).send({
                data: entities.data,
                length: entities.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        }
    });


    fastify.route<{Params: { id: string; }, Body: IContextData}>({
        method: 'PUT',
        url: '/api/contexts/:id',
        schema: {
            description: 'Update a Context',
            tags: ['contexts'],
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
                const entity = await ContextResolver.getInstance().updateContext(request.params.id, request.body, request.User);
                reply.status(200).send(entity);
            }
        }
    });

    
}