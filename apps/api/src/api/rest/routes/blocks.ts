import type { FastifyInstance } from "fastify";
import BlockDocumentTypeResolver from "../../../resolvers/BlockDocumentTypeResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

/**
 * @file REST routes of the block system: the document types the installed apps render, with the
 * block types each one draws. Read only, a document type comes with the registration of its app.
 */

export function routeBlocks(fastify: FastifyInstance) {

    fastify.route<{ Querystring: { limit: number; skip: number; sort: string; filter: string } }>({
        method: "GET",
        url: "/api/blocks/documentTypes",
        schema: {
            description: "Get the document types of the block system",
            tags: ["blocks"],
            response: 200,
            security: [
                {
                    "Authorization": [],
                },
            ],
            querystring: {
                type: "object",
                properties: {
                    limit: { type: "number" },
                    skip: { type: "number" },
                    sort: { type: "string" },
                    filter: { type: "string" },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const queryParams = buildQueryParameters({
                limit: request.query.limit,
                skip: request.query.skip,
                sort: request.query.sort,
                filter: request.query.filter,
            });

            const documentTypes = await BlockDocumentTypeResolver.getInstance().getDocumentTypes({
                user: request.User,
                ...queryParams,
            });

            reply.status(200).send({
                data: documentTypes.data,
                length: documentTypes.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        },
    });


    fastify.route<{ Params: { id: string } }>({
        method: "GET",
        url: "/api/blocks/documentTypes/:id",
        schema: {
            description: "Get a document type of the block system by its hid",
            tags: ["blocks"],
            response: 200,
            security: [
                {
                    "Authorization": [],
                },
            ],
            params: {
                type: "object",
                properties: {
                    id: { type: "string" },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const documentType = await BlockDocumentTypeResolver.getInstance().getDocumentTypeById(request.params.id, request.User);
            reply.status(200).send(documentType);
        },
    });
}
