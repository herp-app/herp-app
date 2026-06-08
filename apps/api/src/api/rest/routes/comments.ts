import type { FastifyInstance } from "fastify";
import CommentResolver from "../../../resolvers/CommentResolver.js";

/**
 * Comment CRUD endpoints. Gating (Comment hierarchy) and author-only
 * edit/delete live in CommentResolver; failures propagate to the shared
 * error handler.
 */
export function routeComments(fastify: FastifyInstance) {

    // List comments on a content document.
    fastify.route<{ Params: { parentHid: string } }>({
        method: "GET",
        url: "/api/comments/:parentHid",
        schema: {
            description: "Get the comments on a content document",
            tags: ["comments"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { parentHid: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await CommentResolver.getInstance().getComments({
                user: request.User,
                parentHid: request.params.parentHid,
            });
            reply.status(200).send({ data, length: data.length });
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
