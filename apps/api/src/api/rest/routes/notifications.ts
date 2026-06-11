import type { FastifyInstance } from "fastify";
import type { INotificationInput } from "../../../system/notifications/NotificationService.js";
import NotificationResolver from "../../../resolvers/NotificationResolver.js";

/**
 * Notification endpoints. Delivery is per-role and every read/act is scoped to
 * the caller's own roles in NotificationResolver; failures propagate to the
 * shared error handler.
 */
export function routeNotifications(fastify: FastifyInstance) {

    // The caller's open notifications (any of their roles, not dismissed).
    fastify.route({
        method: "GET",
        url: "/api/notifications",
        schema: {
            description: "List the caller's notifications",
            tags: ["notifications"],
            response: 200,
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const result = await NotificationResolver.getInstance().list({ user: request.User });
            reply.status(200).send(result);
        },
    });

    // Create a notification (UI-created persistent notifications).
    fastify.route<{ Body: INotificationInput }>({
        method: "POST",
        url: "/api/notifications",
        schema: {
            description: "Create a notification on a role",
            tags: ["notifications"],
            response: 200,
            security: [{ "Authorization": [] }],
            body: { type: "object", additionalProperties: true },
        },
        handler: async function (request, reply) {
            const data = await NotificationResolver.getInstance().createNotification({ user: request.User, input: request.body });
            reply.status(200).send({ data });
        },
    });

    // Mark a notification read.
    fastify.route<{ Params: { id: string }, Body: { read?: boolean } }>({
        method: "PATCH",
        url: "/api/notifications/:id/read",
        schema: {
            description: "Mark a notification read (recipient only)",
            tags: ["notifications"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
            body: { type: "object", properties: { read: { type: "boolean" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await NotificationResolver.getInstance().markRead({ user: request.User, id: request.params.id, read: request.body?.read });
            reply.status(200).send({ data });
        },
    });

    // Dismiss (soft-delete) a notification — clears it for the whole role.
    fastify.route<{ Params: { id: string } }>({
        method: "DELETE",
        url: "/api/notifications/:id",
        schema: {
            description: "Dismiss a notification (recipient only)",
            tags: ["notifications"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await NotificationResolver.getInstance().dismiss({ user: request.User, id: request.params.id });
            reply.status(200).send({ data });
        },
    });
}
