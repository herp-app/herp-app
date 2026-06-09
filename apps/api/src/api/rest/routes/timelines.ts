import type { FastifyInstance } from "fastify";
import type { ITimeline } from "../../../system/timelines/Timeline.js";
import TimelineResolver from "../../../resolvers/TimelineResolver.js";

/**
 * Timeline endpoints:
 *   - config CRUD on /api/timelines (gated by Timeline permissions, persisted
 *     via migration)
 *   - the aggregated feed on /api/timeline/:parentHid (per-source permission
 *     filtering)
 */
export function routeTimelines(fastify: FastifyInstance) {

    // ── Aggregated feed ────────────────────────────────────────────────
    fastify.route<{ Params: { parentHid: string } }>({
        method: "GET",
        url: "/api/timeline/:parentHid",
        schema: {
            description: "Get the aggregated timeline feed for a content document",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { parentHid: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await TimelineResolver.getInstance().getTimeline({
                user: request.User,
                parentHid: request.params.parentHid,
            });
            reply.status(200).send({ data, length: data.length });
        },
    });

    // ── Config CRUD ────────────────────────────────────────────────────
    fastify.route({
        method: "GET",
        url: "/api/timelines",
        schema: {
            description: "List timeline configurations",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const data = await TimelineResolver.getInstance().getTimelines(request.User);
            reply.status(200).send({ data, length: data.length });
        },
    });

    // Config schema for the create/edit form (static route before :id).
    fastify.route({
        method: "GET",
        url: "/api/timelines/schema",
        schema: {
            description: "Get the timeline configuration schema",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const data = await TimelineResolver.getInstance().getTimelineSchema(request.User);
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: "GET",
        url: "/api/timelines/:id",
        schema: {
            description: "Get a timeline configuration by id",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await TimelineResolver.getInstance().getTimelineById(request.User, request.params.id);
            reply.status(200).send(data);
        },
    });

    fastify.route({
        method: "POST",
        url: "/api/timelines",
        schema: {
            description: "Create a timeline configuration",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const data = await TimelineResolver.getInstance().createTimeline(
                { ...(request.body as ITimeline), type: "timeline" },
                request.User,
                "rest-api",
            );
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: "PUT",
        url: "/api/timelines/:id",
        schema: {
            description: "Update a timeline configuration",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            const data = await TimelineResolver.getInstance().updateTimeline(
                request.params.id,
                request.body as Partial<ITimeline>,
                request.User,
                "rest-api",
            );
            reply.status(200).send(data);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: "DELETE",
        url: "/api/timelines/:id",
        schema: {
            description: "Delete a timeline configuration",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
        },
        handler: async function (request, reply) {
            await TimelineResolver.getInstance().deleteTimeline(request.params.id, request.User, "rest-api");
            reply.status(200).send({ deleted: true });
        },
    });
}
