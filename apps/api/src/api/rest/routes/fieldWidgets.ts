import type { FastifyInstance } from "fastify";
import type { IFieldWidget } from "../../../system/fieldWidgets/FieldWidget.js";
import FieldWidgetResolver from "../../../resolvers/FieldWidgetResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

export function routeFieldWidgets(fastify: FastifyInstance) {

    // FIELD WIDGET TYPES
    
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/fieldWidgets/types',
        schema: {
            description: 'Get all fieldWidgetTypes',
            tags: ['fields'],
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

            const fields = await FieldWidgetResolver.getInstance().getFieldWidgetTypes({
                user: request.User,
                ...queryParams,
            });

            reply.status(200).send({
                data: fields.data,
                length: fields.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/fieldWidgets/types/:id',
        schema: {
            description: 'Get a fieldWidgetType by id',
            tags: ['fields'],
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
            const field = await FieldWidgetResolver.getInstance().getFieldWidgetTypeById(request.params.id, request.User);
            reply.status(200).send(field);
        }
    });

    // FIELD WIDGETS

    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/fieldWidgets',
        schema: {
            description: 'Get all fieldWidgets',
            tags: ['fields'],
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

            const fields = await FieldWidgetResolver.getInstance().getFieldWidgets({
                user: request.User,
                ...queryParams,
            });

            reply.status(200).send({
                data: fields.data,
                length: fields.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/fieldWidgets/:id',
        schema: {
            description: 'Get a fieldWidget by id',
            tags: ['fields'],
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
            const field = await FieldWidgetResolver.getInstance().getFieldWidgetById(request.params.id, request.User);
            reply.status(200).send(field);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/fieldWidgets',
        schema: {
            description: 'Create a field widget',
            tags: ['fields'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const field = await FieldWidgetResolver.getInstance().createFieldWidget({...request.body as IFieldWidget, type: "fieldWidget"}, request.User, 'rest-api');
            reply.status(200).send(field);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/fieldWidgets/:id',
        schema: {
            description: 'Update a field widget',
            tags: ['fields'],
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
                const field = await FieldWidgetResolver.getInstance().updateFieldWidget(request.params.id, request.body as Partial<IFieldWidget>, request.User, 'rest-api');
                reply.status(200).send(field);
            }
        }
    });



    fastify.route<{Params: { id: string; }}>({
        method: 'DELETE',
        url: '/api/fieldWidgets/:id',
        schema: {
            description: 'Delete a field widget',
            tags: ['fields'],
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
            await FieldWidgetResolver.getInstance().deleteFieldWidget(request.params.id, request.User, 'rest-api');
            reply.status(200).send({ success: true });
        }
    });


}