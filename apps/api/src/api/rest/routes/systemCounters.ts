import type { FastifyInstance } from "fastify";
import CounterResolver from "../../../resolvers/CounterResolver.js";

/**
 * @file The counters behind `{{index(…)}}` on the admin surface — `/api/system/counters/*`: list
 * them, set a value, compact a weight counter. Permissions are checked in CounterResolver.
 */

interface CounterParams {
    name: string;
}

interface CounterBody {
    value: number;
}

export function routeSystemCounters(fastify: FastifyInstance) {
    fastify.route({
        method: "GET",
        url: "/api/system/counters",
        schema: {
            description: "Every counter: its last handed-out value joined with its yml definition",
            tags: ["system"],
            response: 200,
            security: [{ Authorization: [] }],
        },
        handler: async function (request, reply) {
            reply.status(200).send(await CounterResolver.getInstance().list(request.User));
        },
    });

    fastify.route<{ Params: CounterParams; Body: CounterBody }>({
        method: "PUT",
        url: "/api/system/counters/:name",
        schema: {
            description: "Sets a counter's last handed-out value; the next draw returns value + 1",
            tags: ["system"],
            response: 200,
            security: [{ Authorization: [] }],
            params: { type: "object", properties: { name: { type: "string", minLength: 1 } }, required: ["name"] },
            body: {
                type: "object",
                properties: { value: { type: "integer", minimum: 0 } },
                required: ["value"],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            reply.status(200).send(await CounterResolver.getInstance().set(request.User, request.params.name, request.body.value));
        },
    });

    fastify.route<{ Params: CounterParams }>({
        method: "POST",
        url: "/api/system/counters/:name/compact",
        schema: {
            description: "Renumbers the records of a weight counter (kind: weight) densely from 1 in their current order",
            tags: ["system"],
            response: 200,
            security: [{ Authorization: [] }],
            params: { type: "object", properties: { name: { type: "string", minLength: 1 } }, required: ["name"] },
        },
        handler: async function (request, reply) {
            reply.status(200).send(await CounterResolver.getInstance().compact(request.User, request.params.name));
        },
    });
}
