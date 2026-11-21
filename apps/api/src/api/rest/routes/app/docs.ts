import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';

/**
 * @file App route of the documentation of an app (`GET /api/apps/:id/docs`): the readme, the
 * documentation and the release note of the running version.
 */

export function routeAppDocs(fastify: FastifyInstance) {
    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/docs',
        schema: {
            description: 'The readme, the documentation and the release note of the running version of an app',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            // A declared readme or docs folder that is missing: the page shows the reason.
            await withAppError(reply, async () => {
                const docs = await AppResolver.getInstance().getDocs(request.params.id, request.User);
                reply.status(200).send(docs);
            });
        },
    });
}
