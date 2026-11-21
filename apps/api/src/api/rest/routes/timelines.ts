import type { FastifyInstance } from "fastify";
import type { ITimeline } from "../../../system/timelines/Timeline.js";
import TimelineResolver from "../../../resolvers/TimelineResolver.js";

/**
 * @file Timeline endpoints:
 *   - config CRUD on /api/timelines (gated by Timeline permissions, persisted
 *     via migration)
 *   - the aggregated feed on /api/timelines/:id/feed/:parentHid (per-source
 *     permission filtering)
 *   - the number of events of that feed on /api/timelines/:id/count/:parentHid
 *     (same permission filtering, no entries loaded)
 *
 * The config decides *what* the feed shows; the aggregator builds the per-source
 * filters from it. The client passes only the two identifiers: which timeline
 * (`id`) and which content document (`parentHid`). The generic `?filter=` lives
 * on the config list, not here.
 */
export function routeTimelines(fastify: FastifyInstance) {

    // ── Aggregated feed ────────────────────────────────────────────────
    // Keyed on the timeline config (id) and the content document (parentHid).
    // The aggregator maps the parent onto each source (versions/comments via
    // `parent`, plug-ins via their parentReferenceField) — the client builds no
    // filter.
    fastify.route<{ Params: { id: string, parentHid: string }, Querystring: { before?: string } }>({
        method: "GET",
        url: "/api/timelines/:id/feed/:parentHid",
        schema: {
            description: "Get one (paged) page of a timeline feed. Pass ?before=<ISO> to load older entries.",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { id: { type: "string" }, parentHid: { type: "string" } },
                additionalProperties: false,
            },
            querystring: {
                type: "object",
                properties: { before: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const page = await TimelineResolver.getInstance().getTimeline({
                user: request.User,
                timelineId: request.params.id,
                parentHid: request.params.parentHid,
                before: request.query.before,
            });
            reply.status(200).send({ data: page.entries, length: page.entries.length, nextBefore: page.nextBefore, hasMore: page.hasMore });
        },
    });

    // ── Event count ────────────────────────────────────────────────────
    // The total of the feed's sources for one content document, for a count
    // badge: nothing is loaded. The static `count` segment keeps it apart from
    // /api/timelines/:id.
    fastify.route<{ Params: { id: string, parentHid: string } }>({
        method: "GET",
        url: "/api/timelines/:id/count/:parentHid",
        schema: {
            description: "Get the number of events of a timeline feed for a content document, without loading the entries.",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: "object",
                properties: { id: { type: "string" }, parentHid: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const count = await TimelineResolver.getInstance().getTimelineCount({
                user: request.User,
                timelineId: request.params.id,
                parentHid: request.params.parentHid,
            });
            reply.status(200).send({ count });
        },
    });

    // ── Designer preview ───────────────────────────────────────────────
    // Builds a capped feed from an in-flight (unsaved) config so the designer
    // previews edits live without touching the stored timeline.
    fastify.route<{ Body: { config: ITimeline; parentHid: string; limitPerSource?: number } }>({
        method: "POST",
        url: "/api/timelines/preview",
        schema: {
            description: "Preview a timeline feed for an in-progress (unsaved) config",
            tags: ["timelines"],
            response: 200,
            security: [{ "Authorization": [] }],
            body: {
                type: "object",
                properties: {
                    config: { type: "object", additionalProperties: true },
                    parentHid: { type: "string" },
                    limitPerSource: { type: "number" },
                },
                required: ["config", "parentHid"],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const data = await TimelineResolver.getInstance().previewTimeline({
                user: request.User,
                config: request.body.config,
                parentHid: request.body.parentHid,
                limitPerSource: request.body.limitPerSource,
            });
            reply.status(200).send({ data, length: data.length });
        },
    });

    // ── Config CRUD ────────────────────────────────────────────────────
    fastify.route<{ Querystring: { filter?: string } }>({
        method: "GET",
        url: "/api/timelines",
        schema: {
            description: "List timeline configurations, filterable via the generic herp filter (e.g. by `target`)",
            tags: ["timelines"],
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
            const data = await TimelineResolver.getInstance().getTimelines(request.User, filter);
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
