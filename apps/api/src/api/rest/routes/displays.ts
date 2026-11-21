import type { FastifyInstance } from "fastify";
import type { IDisplay } from "../../../system/displays/Display.js";
import DisplayResolver from "../../../resolvers/DisplayResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

export function routeDisplays(fastify: FastifyInstance) {


    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/displays',
        schema: {
            description: 'Get all displays',
            tags: ['displays'],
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

            const displays = await DisplayResolver.getInstance().getDisplays({
                user: request.User,
                ...queryParams,
            });

            reply.status(200).send({
                data: displays.data,
                length: displays.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/displays/:id',
        schema: {
            description: 'Get an display by id',
            tags: ['displays'],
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
            const display = await DisplayResolver.getInstance().getDisplayById(request.params.id, request.User);
            reply.status(200).send(display);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/displays',
        schema: {
            description: 'Create an display',
            tags: ['displays'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const display = await DisplayResolver.getInstance().createDisplay({...request.body as IDisplay, type: "display"}, request.User, 'rest-api');
            reply.status(200).send(display);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/displays/:id',
        schema: {
            description: 'Update an display',
            tags: ['displays'],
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
                const display = await DisplayResolver.getInstance().updateDisplay(request.params.id, request.body as Partial<IDisplay>, request.User, 'rest-api');
                reply.status(200).send(display);
            }
        }
    });


    fastify.route({
        method: 'GET',
        url: '/api/displays/schema',
        schema: {
            description: 'Get display schema',
            tags: ['displays'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
        },
        handler: async function (request, reply) {
            const displaySchema = await DisplayResolver.getInstance().getDisplaySchema(request.User);
            reply.status(200).send(displaySchema);
        }
    });


}