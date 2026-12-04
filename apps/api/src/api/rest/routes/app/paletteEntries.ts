import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import { authorizedSecurity } from './shared.js';

/**
 * @file App route of the search palette entries (`GET /api/apps/palette-entries`): the entries the
 * installed apps add to the palette, for the apps the user may read, as a list.
 */

export function routeAppPaletteEntries(fastify: FastifyInstance) {
    fastify.route({
        method: 'GET',
        url: '/api/apps/palette-entries',
        schema: {
            description: 'The entries installed apps add to the search palette, for the apps the user may read. Each carries the url of its panel bundle.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
        },
        handler: async function (request, reply) {
            const entries = await AppResolver.getInstance().getPaletteEntries(request.User);
            reply.status(200).send(entries);
        },
    });
}
