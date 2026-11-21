import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';

/**
 * @file App route of the optional sidecars: the choice which of them run, changed after the
 * install (`PUT /api/apps/:id/sidecars`). The choice at install time is part of the install route.
 */

export function routeAppSidecars(fastify: FastifyInstance) {
    fastify.route<{ Params: { id: string }; Body: { sidecars: Record<string, boolean> } }>({
        method: 'PUT',
        url: '/api/apps/:id/sidecars',
        schema: {
            description: 'Choose which optional sidecars run on this installation. Takes effect when the container is next created — redeploy to apply.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            body: {
                type: 'object',
                properties: {
                    sidecars: {
                        type: 'object',
                        additionalProperties: { type: 'boolean' },
                    },
                },
                required: ['sidecars'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().setSidecarChoices(request.params.id, request.body.sidecars, request.User);
                reply.status(200).send(result);
            });
        },
    });
}
