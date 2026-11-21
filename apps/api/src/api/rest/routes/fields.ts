import type { FastifyInstance } from "fastify";
import type { IFieldMigrationDecision } from "herp-types";
import type { IField } from "../../../system/fields/Field.js";
import FieldResolver from "../../../resolvers/FieldResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

export function routeFields(fastify: FastifyInstance) {

    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/fields',
        schema: {
            description: 'Get all fields',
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

            const fields = await FieldResolver.getInstance().getFields({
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
        url: '/api/fields/:id',
        schema: {
            description: 'Get an field by id',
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
            const field = await FieldResolver.getInstance().getFieldById(request.params.id, request.User);
            reply.status(200).send(field);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/fields',
        schema: {
            description: 'Create a field',
            tags: ['fields'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const field = await FieldResolver.getInstance().createField({...request.body as IField, type: "field"}, request.User, 'rest-api');
            reply.status(200).send(field);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/fields/:id',
        schema: {
            description: 'Update an field',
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
                // `__migration` is a side-band data-migration decision channel, not field data.
                const { __migration, ...body } = (request.body ?? {}) as Partial<IField> & { __migration?: Array<IFieldMigrationDecision> };
                const field = await FieldResolver.getInstance().updateField(request.params.id, body as Partial<IField>, request.User, 'rest-api', __migration);
                reply.status(200).send(field);
            }
        }
    });


    fastify.route({
        method: 'GET',
        url: '/api/fields/types',
        schema: {
            description: 'Get all field types',
            tags: ['fields'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
        },
        handler: async function (request, reply) {
            const fields = await FieldResolver.getInstance().getFieldTypes(request.User);
            reply.status(200).send(fields);
        }
    });

    
}