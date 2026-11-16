import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import AppError from '../../../../system/apps/AppError.js';
import { authorizedSecurity } from './shared.js';

/**
 * @file App routes that add a core-managed app: start the provisioning (pull the image and run
 * the container), read its progress, and remove its container after a failed add.
 */

/** Schema of the params of the routes of one provisioning. */
const provisioningParamsSchema = {
    type: 'object',
    properties: {
        provisioningId: { type: 'string' },
    },
    additionalProperties: false,
};

export function routeAppManaged(fastify: FastifyInstance) {
    fastify.route<{ Body: { image: string; name?: string; pullSource?: string } }>({
        method: 'POST',
        url: '/api/apps/managed',
        schema: {
            description: 'Add a core-managed app: pull its image and run the container. Only the image reference is required — the app reports its own name/version via self-registration, and the container alias is derived from the image.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            body: {
                type: 'object',
                properties: {
                    image: { type: 'string' },
                    name: { type: 'string' },
                    pullSource: { type: 'string' },
                },
                required: ['image'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().addManagedApp(request.body, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    e.statusCode = e.status === 'badData' ? 400 : 503;
                    throw e;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { provisioningId: string } }>({
        method: 'GET',
        url: '/api/apps/managed/:provisioningId/status',
        schema: {
            description: 'Provisioning progress of a managed-app add: ordered steps (pull/run/register) + logs',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: provisioningParamsSchema,
        },
        handler: async function (request, reply) {
            const provisioning = await AppResolver.getInstance().getProvisioning(request.params.provisioningId, request.User);
            if (!provisioning) {
                reply.status(404).send({ message: 'Unknown provisioning' });
                return;
            }
            reply.status(200).send(provisioning);
        },
    });

    fastify.route<{ Params: { provisioningId: string } }>({
        method: 'DELETE',
        url: '/api/apps/managed/:provisioningId',
        schema: {
            description: 'Remove a managed provisioning\'s container (cleanup after a failed or timed-out add)',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: provisioningParamsSchema,
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().removeProvisioning(request.params.provisioningId, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });
}
