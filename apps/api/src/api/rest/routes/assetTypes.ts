import type { FastifyInstance } from "fastify";
import type { IAssetType } from "../../../system/assetTypes/AssetType.js";
import AssetTypeResolver from "../../../resolvers/AssetTypeResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

/**
 * @file REST routes of asset type configurations: list (with filter and free-text `q`),
 * read, create, update and delete. Routes only call the AssetTypeResolver.
 */

export function routeAssetTypes(fastify: FastifyInstance) {


    fastify.route<{ Querystring: { limit: number, skip: number, sort: string, filter: string, q: string } }>({
        method: 'GET',
        url: '/api/asset-types',
        schema: {
            description: 'Get all asset types',
            tags: ['assetTypes'],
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

            const assetTypes = await AssetTypeResolver.getInstance().getAssetTypes({
                user: request.User,
                ...queryParams,
            });

            reply.status(200).send({
                data: assetTypes.data,
                length: assetTypes.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        }
    });


    // Static path before the parameterised sibling so "schema" never
    // resolves as an :id.
    fastify.route({
        method: 'GET',
        url: '/api/asset-types/schema',
        schema: {
            description: 'Get asset type schema',
            tags: ['assetTypes'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
        },
        handler: async function (request, reply) {
            const assetTypeSchema = await AssetTypeResolver.getInstance().getAssetTypeSchema(request.User);
            reply.status(200).send(assetTypeSchema);
        }
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/asset-types/:id',
        schema: {
            description: 'Get an asset type by id',
            tags: ['assetTypes'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const assetType = await AssetTypeResolver.getInstance().getAssetTypeById(request.params.id, request.User);
            reply.status(200).send(assetType);
        }
    });


    fastify.route({
        method: 'POST',
        url: '/api/asset-types',
        schema: {
            description: 'Create an asset type',
            tags: ['assetTypes'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const assetType = await AssetTypeResolver.getInstance().createAssetType({ ...request.body as IAssetType, type: "assetType" }, request.User, 'rest-api');
            reply.status(200).send(assetType);
        }
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'PUT',
        url: '/api/asset-types/:id',
        schema: {
            description: 'Update an asset type',
            tags: ['assetTypes'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            if (request.params.id) {
                const assetType = await AssetTypeResolver.getInstance().updateAssetType(request.params.id, request.body as Partial<IAssetType>, request.User, 'rest-api');
                reply.status(200).send(assetType);
            }
        }
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'DELETE',
        url: '/api/asset-types/:id',
        schema: {
            description: 'Delete an asset type',
            tags: ['assetTypes'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            await AssetTypeResolver.getInstance().removeAssetType(request.params.id, request.User, 'rest-api');
            reply.status(200).send({ success: true });
        }
    });
}
