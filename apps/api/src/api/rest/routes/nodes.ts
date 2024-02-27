import { FastifyInstance } from 'fastify';
import NodeResolver from '../../../resolvers/NodeResolver';

export function routeNodes(fastify: FastifyInstance) {
    fastify.route({
        method: 'GET',
        url: '/api/nodes',
        schema: {
            description: 'Get all nodes',
            tags: ['workflows'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            const fields = await NodeResolver.getInstance().getNodes(request.User);
            reply.status(200).send(fields);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/nodes/:id',
        schema: {
            description: 'Get an node by id',
            tags: ['workflows'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                id: { type: 'string' },
            },
        },
        handler: async function (request, reply) {
            const field = await NodeResolver.getInstance().getNodeById(request.User, request.params.id);
            reply.status(200).send(field);
        },
    });
}
