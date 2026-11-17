import type { FastifyInstance } from "fastify";
import type { IBundle } from "../../../system/bundles/Bundle.js";
import BundleResolver from "../../../resolvers/BundleResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

/**
 * @file REST routes of bundle configurations: list (with filter and free-text `q`),
 * read, create, update and delete. Routes only call the BundleResolver.
 */

export function routeBundles(fastify: FastifyInstance) {


    // Login
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string, q: string }}>({
        method: 'GET',
        url: '/api/bundles',
        schema: {
            description: 'Get all bundles',
            tags: ['bundles'],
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
                    q: { type: "string" },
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
                q: request.query.q,
            });

            const bundles = await BundleResolver.getInstance().getBundles({
                user: request.User,
                ...queryParams,
            });
            reply.status(200).send({
                data: bundles.data,
                length: bundles.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/bundles/:id',
        schema: {
            description: 'Get a bundle by id',
            tags: ['bundles'],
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
            const bundle = await BundleResolver.getInstance().getBundleById(request.params.id, request.User);
            reply.status(200).send(bundle);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/bundles',
        schema: {
            description: 'Create a bundle',
            tags: ['bundles'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const bundle = await BundleResolver.getInstance().createBundle({...request.body as IBundle, type: "bundle"}, request.User);
            reply.status(200).send(bundle);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/bundles/:id',
        schema: {
            description: 'Update a bundle',
            tags: ['bundles'],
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
                const bundle = await BundleResolver.getInstance().updateBundle(request.params.id, request.body as Partial<IBundle>, request.User);
                reply.status(200).send(bundle);
            }
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'DELETE',
        url: '/api/bundles/:id',
        schema: {
            description: 'Delete a bundle',
            tags: ['bundles'],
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
            await BundleResolver.getInstance().deleteBundle(request.params.id, request.User);
            reply.status(200).send({ success: true });
        }
    });


    fastify.route({
        method: 'GET',
        url: '/api/bundles/schema',
        schema: {
            tags: ['bundles'],
            description: 'Get bundle schema',
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const bundles = await BundleResolver.getInstance().getBundleSchema(request.User);
            reply.status(200).send(bundles);
        }
    });
    
}