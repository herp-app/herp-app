import type { FastifyInstance } from 'fastify';
import ConfigurationResolver from '../../../resolvers/ConfigurationResolver.js';

export function routeConfiguration(fastify: FastifyInstance) {
    fastify.route({
        method: 'POST',
        url: '/api/configuration/reload',
        schema: {
            description: 'Re-read the configuration files and rebuild the in-memory registries from them, '
                + 'so a yml changed outside the application takes effect without restarting it',
            tags: ['configuration'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            const result = await ConfigurationResolver.getInstance().reload(request.User);
            reply.status(200).send(result);
        },
    });
}
