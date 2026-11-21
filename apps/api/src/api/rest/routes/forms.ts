import type { FastifyInstance } from "fastify";
import type { IForm } from "../../../system/forms/Form.js";
import FormResolver from "../../../resolvers/FormResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

export function routeForms(fastify: FastifyInstance) {

    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/forms',
        schema: {
            description: 'Get all forms',
            tags: ['forms'],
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

            const forms = await FormResolver.getInstance().getForms({
                user: request.User,
                ...queryParams,   
            });

            reply.status(200).send({
                data: forms.data,
                length: forms.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/forms/:id',
        schema: {
            description: 'Get a form by id',
            tags: ['forms'],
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
            const form = await FormResolver.getInstance().getFormById(request.params.id, request.User);
            reply.status(200).send(form);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/forms',
        schema: {
            description: 'Create a form',
            tags: ['forms'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const form = await FormResolver.getInstance().createForm({...request.body as IForm, type: "form"}, request.User, 'rest-api');
            reply.status(200).send(form);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/forms/:id',
        schema: {
            description: 'Update a form',
            tags: ['forms'],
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
                const form = await FormResolver.getInstance().updateForm(request.params.id, request.body as Partial<IForm>, request.User, 'rest-api');
                reply.status(200).send(form);
            }
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/forms/schema',
        schema: {
            description: 'Get form schema',
            tags: ['forms'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
        },
        handler: async function (request, reply) {
            const formSchema = await FormResolver.getInstance().getFormSchema(request.User);
            reply.status(200).send(formSchema);
        }
    });

    
}