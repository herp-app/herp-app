import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import { authorizedSecurity, withAppError } from './shared.js';

/**
 * @file App route of the marketplace (`GET /api/apps/marketplace`): the apps herp.app offers, each
 * with the app record it matches. An unreachable marketplace answers 503 with the reason.
 */

export function routeAppMarketplace(fastify: FastifyInstance) {
    fastify.route({
        method: 'GET',
        url: '/api/apps/marketplace',
        schema: {
            description: 'The apps of the marketplace, each with the id of the app record from the same image repository and whether it is installed',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const entries = await AppResolver.getInstance().getMarketplace(request.User);
                reply.status(200).send(entries);
            });
        },
    });
}
