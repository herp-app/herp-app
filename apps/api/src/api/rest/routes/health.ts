import type { FastifyInstance } from "fastify";

export function routeHealth(fastify: FastifyInstance) {
    fastify.route({
        method: 'GET',
        url: '/api/health',
        handler: async function (_request, reply) {
            reply.send({ status: 'ok' });
        },
    });
}
