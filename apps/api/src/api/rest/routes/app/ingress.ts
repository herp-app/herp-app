import type { FastifyInstance } from 'fastify';
import type { IAppPublishedPort } from 'herp-types';
import AppResolver from '../../../../resolvers/AppResolver.js';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';

/**
 * @file App routes of what an app has reachable from outside: the ports it asks for and the ports
 * this host publishes, the save of the published ports, and the prefix of its public api.
 */

export function routeAppIngress(fastify: FastifyInstance) {
    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/ports',
        schema: {
            description: 'What the app asks to have reachable from outside (its manifest ingress) and what this host publishes for it today',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().getPorts(request.params.id, request.User);
                reply.status(200).send(result);
            });
        },
    });

    fastify.route<{ Params: { id: string }; Body: { prefix: string | null } }>({
        method: 'PUT',
        url: '/api/apps/:id/public-api',
        schema: {
            description: 'Move the app\'s public api (granted in its install or update review) to another prefix, or take it away with null.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            body: {
                type: 'object',
                properties: {
                    prefix: { type: ['string', 'null'] },
                },
                required: ['prefix'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().setPublicApiPrefix(request.params.id, request.body.prefix, request.User);
                reply.status(200).send(result);
            });
        },
    });

    fastify.route<{ Params: { id: string }; Body: { ports: Array<IAppPublishedPort> } }>({
        method: 'PUT',
        url: '/api/apps/:id/ports',
        schema: {
            description: 'Publish (or stop publishing) the app\'s ports on the docker host. Takes effect when the container is next created — redeploy to apply.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            body: {
                type: 'object',
                properties: {
                    ports: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                container: { type: 'number' },
                                host: { type: 'number' },
                                bindAddress: { type: 'string' },
                                protocol: { type: 'string', enum: ['tcp', 'udp'] },
                                // The sidecar the port belongs to; absent means the app container.
                                sidecar: { type: 'string' },
                            },
                            required: ['container', 'host'],
                            additionalProperties: false,
                        },
                    },
                },
                required: ['ports'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().setPorts(request.params.id, request.body.ports, request.User);
                reply.status(200).send(result);
            });
        },
    });
}
