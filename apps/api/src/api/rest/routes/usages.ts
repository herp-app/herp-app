import type { FastifyInstance } from "fastify";
import UsageResolver from "../../../resolvers/UsageResolver.js";

/**
 * Generic "used in" lookup — where is a content record referenced?
 * Powers the asset detail sidebar; the target type is derived from the hid,
 * so the same endpoint serves any entity (e.g. a calculation).
 */
export function routeUsages(fastify: FastifyInstance) {

    fastify.route<{ Params: { hid: string } }>({
        method: 'GET',
        url: '/api/usages/:hid',
        schema: {
            description: 'List content referencing the given content hid, grouped by field site',
            tags: ['usages'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    hid: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const usages = await UsageResolver.getInstance().usages({
                user: request.User,
                hid: request.params.hid,
                tenant: request.tenant,
            });
            reply.status(200).send(usages);
        }
    });
}
