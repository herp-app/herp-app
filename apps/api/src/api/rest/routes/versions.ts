import type { FastifyInstance } from "fastify";
import VersionResolver from "../../../resolvers/VersionResolver.js";

/**
 * Read-only endpoints for the Versions module. Gating (version_read /
 * version_reconstruct) lives in VersionResolver; permission failures
 * propagate to the shared error handler.
 */
export function routeVersions(fastify: FastifyInstance) {

    // Change history for a content document.
    fastify.route<{ Params: { parentHid: string } }>({
        method: "GET",
        url: "/api/versions/:parentHid",
        schema: {
            description: "Get the change history (light records) of a content document",
            tags: ["versions"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { parentHid: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await VersionResolver.getInstance().getHistory({
                user: request.User,
                parentHid: request.params.parentHid,
            });
            reply.status(200).send({ data, length: data.length });
        },
    });

    // Full point-in-time reconstruction of a content document.
    fastify.route<{ Params: { parentHid: string }, Querystring: { version?: string } }>({
        method: "GET",
        url: "/api/versions/:parentHid/reconstruct",
        schema: {
            description: "Reconstruct the full state of a content document at a given version (latest if omitted)",
            tags: ["versions"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { parentHid: { type: "string" } },
                additionalProperties: false,
            },
            querystring: {
                type: "object",
                properties: { version: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await VersionResolver.getInstance().reconstruct({
                user: request.User,
                parentHid: request.params.parentHid,
                versionHid: request.query.version,
            });
            reply.status(200).send({ data });
        },
    });
}
