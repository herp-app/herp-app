import type { FastifyInstance } from "fastify";
import type { IFilter } from "../../../system/filters/Filter.js";
import type { SearchSort } from "../../../system/search/SearchEngine.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import { UnsupportedSearchFilterError } from "../../../adapters/search/MeilisearchAdapter.js";

interface SearchBody {
    q?: string;
    types?: string[];
    filter?: IFilter;
    sort?: SearchSort[];
    page?: number;
    limit?: number;
    highlight?: string[];
    facets?: string[];
    perType?: number;
}

export function routeContentSearch(fastify: FastifyInstance) {
    fastify.route<{ Body: SearchBody }>({
        method: "POST",
        url: "/api/content/search",
        schema: {
            description: "Full-text + filter search across content types. Returns hits (_hid, _type) — hydrate separately. With `perType` every type answers on its own (hits interleaved by type, `totals` per type).",
            tags: ["content"],
            response: 200,
            security: [{ Authorization: [] }],
            body: {
                type: "object",
                properties: {
                    q: { type: "string" },
                    types: { type: "array", items: { type: "string" } },
                    filter: { type: "object", additionalProperties: true },
                    sort: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: { field: { type: "string" }, dir: { type: "string", enum: ["asc", "desc"] } },
                            required: ["field", "dir"],
                            additionalProperties: false,
                        },
                    },
                    page: { type: "number" },
                    limit: { type: "number" },
                    highlight: { type: "array", items: { type: "string" } },
                    facets: { type: "array", items: { type: "string" } },
                    perType: { type: "number", minimum: 1 },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const body = request.body;
            try {
                const result = await ContentResolver.getInstance().search({
                    user: request.User,
                    tenant: request.tenant,
                    q: body.q,
                    types: body.types,
                    filter: body.filter,
                    sort: body.sort,
                    page: body.page,
                    limit: body.limit,
                    highlight: body.highlight,
                    facets: body.facets,
                    perType: body.perType,
                });
                reply.status(200).send(result);
            } catch (error) {
                if (error instanceof UnsupportedSearchFilterError) {
                    reply.status(400).send({ error: error.message });
                    return;
                }
                throw error;
            }
        },
    });
}
