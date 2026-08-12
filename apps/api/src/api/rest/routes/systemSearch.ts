import type { FastifyInstance } from "fastify";
import SearchIndexResolver from "../../../resolvers/SearchIndexResolver.js";

interface TargetBody {
    /** `bundle/entity` to narrow to one type; omitted runs every search-enabled type. */
    type?: string;
}

/**
 * Operating the search index from the admin surface — `/api/system/search/*`.
 *
 * Sits under `/system` next to the core's own maintenance routes (restart, configuration reload):
 * reindex and drift repair are instance-wide operations, not content CRUD. All three are gated on
 * the `SearchIndex / manage` permission inside {@link SearchIndexResolver}.
 */
export function routeSystemSearch(fastify: FastifyInstance) {
    fastify.route({
        method: "GET",
        url: "/api/system/search/types",
        schema: {
            description: "The search-enabled content types offered as reindex/repair targets",
            tags: ["system"],
            response: 200,
            security: [{ Authorization: [] }],
        },
        handler: async function (request, reply) {
            const data = await SearchIndexResolver.getInstance().types(request.User);
            reply.status(200).send({ data, length: data.length });
        },
    });

    fastify.route<{ Body: TargetBody }>({
        method: "POST",
        url: "/api/system/search/reindex",
        schema: {
            description: "(Re)index live content — a single type when `type` is given, else every type. Upsert-only.",
            tags: ["system"],
            response: 200,
            security: [{ Authorization: [] }],
            body: {
                type: "object",
                properties: { type: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const result = await SearchIndexResolver.getInstance().reindex(request.User, request.body?.type);
            reply.status(200).send(result);
        },
    });

    fastify.route<{ Body: TargetBody }>({
        method: "POST",
        url: "/api/system/search/repair",
        schema: {
            description: "Drift repair — reindex live content and remove stale index entries. Single type or all.",
            tags: ["system"],
            response: 200,
            security: [{ Authorization: [] }],
            body: {
                type: "object",
                properties: { type: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const result = await SearchIndexResolver.getInstance().repair(request.User, request.body?.type);
            reply.status(200).send(result);
        },
    });
}
