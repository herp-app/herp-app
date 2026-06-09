import type { FastifyInstance } from "fastify";
import CommentResolver from "../../../resolvers/CommentResolver.js";

/**
 * Comment CRUD endpoints. Gating (Comment hierarchy) and author-only
 * edit/delete live in CommentResolver; failures propagate to the shared
 * error handler.
 */
export function routeComments(fastify: FastifyInstance) {

    // Comment list — generic herp filter (e.g. by parent), or unfiltered for
    // all comments (activity views). Each record is permission-filtered per result.
    fastify.route<{ Querystring: { filter?: string } }>({
        method: "GET",
        url: "/api/comments",
        schema: {
            description: "List comments, filterable via the generic herp filter",
            tags: ["comments"],
            response: 200,
            security: [{ "Authorization": [] }],
            querystring: {
                type: "object",
                properties: { filter: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const filter = request.query.filter ? JSON.parse(request.query.filter) : undefined;
            const result = await CommentResolver.getInstance().list({ user: request.User, filter });
            reply.status(200).send(result);
        },
    });

    // Create a comment.
    fastify.route<{ Params: { parentHid: string }, Body: { body: string; mentions?: string[] } }>({
        method: "POST",
        url: "/api/comments/:parentHid",
        schema: {
            description: "Create a comment on a content document",
            tags: ["comments"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { parentHid: { type: "string" } },
                additionalProperties: false,
            },
            body: {
                type: "object",
                properties: {
                    body: { type: "string" },
                    mentions: { type: "array", items: { type: "string" } },
                },
                required: ["body"],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await CommentResolver.getInstance().createComment({
                user: request.User,
                parentHid: request.params.parentHid,
                body: request.body.body,
                mentions: request.body.mentions,
                tenant: request.tenant,
            });
            reply.status(200).send({ data });
        },
    });

    // Edit a comment (author only).
    fastify.route<{ Params: { id: string }, Body: { body?: string; mentions?: string[] } }>({
        method: "PATCH",
        url: "/api/comments/:id",
        schema: {
            description: "Edit a comment (author only)",
            tags: ["comments"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { id: { type: "string" } },
                additionalProperties: false,
            },
            body: {
                type: "object",
                properties: {
                    body: { type: "string" },
                    mentions: { type: "array", items: { type: "string" } },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await CommentResolver.getInstance().updateComment({
                user: request.User,
                id: request.params.id,
                body: request.body.body,
                mentions: request.body.mentions,
            });
            reply.status(200).send({ data });
        },
    });

    // Delete a comment (author only).
    fastify.route<{ Params: { id: string } }>({
        method: "DELETE",
        url: "/api/comments/:id",
        schema: {
            description: "Delete a comment (author only)",
            tags: ["comments"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { id: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await CommentResolver.getInstance().deleteComment({
                user: request.User,
                id: request.params.id,
            });
            reply.status(200).send({ data });
        },
    });
}
