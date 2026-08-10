import type { FastifyInstance } from "fastify";

export function routeHealth(fastify: FastifyInstance) {
    fastify.route({
        method: 'GET',
        url: '/api/health',
        handler: async function (_request, reply) {
            // Uptime rides along the way the service SDK's health does — it is what the System
            // dashboard shows, and a process age is no secret worth an auth gate.
            reply.send({ status: 'ok', uptime: Math.round(process.uptime()) });
        },
    });
}
