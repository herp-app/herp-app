import { FastifyInstance } from "fastify";
import BundleResolver from "../../../resolvers/BundleResolver";
import { IBundle } from "../../../system/bundles/Bundle";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils";

export function routeBundles(fastify: FastifyInstance) {


    // Login
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/api/bundles',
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
                limit: { type: "number" },
                skip: { type: "number" },
                sort: { type: "string" },
                filter: { type: "string" },
            },
        },
        handler: async function (request, reply) {
            const queryParams = buildQueryParameters({
                limit: request.query.limit,
                skip: request.query.skip,
                sort: request.query.sort,
                filter: request.query.filter,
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
        url: '/api/api/bundles/:id',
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
                id: { type: "string"}
            },
        },
        handler: async function (request, reply) {
            const bundle = await BundleResolver.getInstance().getBundleById(request.params.id, request.User);
            reply.status(200).send(bundle);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/api/bundles',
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
        url: '/api/api/bundles/:id',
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
                  id: { type: "string"}
              }
        },
        handler: async function (request, reply) {
            if (request.params.id) {
                const bundle = await BundleResolver.getInstance().updateBundle(request.params.id, request.body as Partial<IBundle>, request.User);
                reply.status(200).send(bundle);
            }
        }
    });


    fastify.route({
        method: 'GET',
        url: '/api/api/bundles/schema',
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