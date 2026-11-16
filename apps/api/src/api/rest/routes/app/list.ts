import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import { buildQueryParameters } from '../../../../system/utils/query/QueryUtils.js';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';

/**
 * @file App routes of the app list: the list of all apps, one app, the removal of a not installed
 * app from the list, and the app schema.
 */

export function routeAppList(fastify: FastifyInstance) {
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string, q: string }}>({
        method: 'GET',
        url: '/api/apps',
        schema: {
            description: 'Get a list of all apps',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            querystring: {
                type: 'object',
                properties: {
                    limit: { type: "number" },
                    skip: { type: "number" },
                    sort: { type: "string" },
                    filter: { type: "string" },
                    q: { type: "string" },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const queryParams = buildQueryParameters({
                limit: request.query.limit,
                skip: request.query.skip,
                sort: request.query.sort,
                filter: request.query.filter,
                q: request.query.q,
            });
            const apps = await AppResolver.getInstance().getApps({
                user: request.User,
                ...queryParams,
            });
            reply.status(200).send({
                data: apps.data,
                length: apps.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        },
    });

    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/apps/:id',
        schema: {
            description: 'Get one app. It carries `_can` with what the viewer may do with it (settings, logs).',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            const app = await AppResolver.getInstance().getAppById(request.params.id, request.User);
            reply.status(200).send(app);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'DELETE',
        url: '/api/apps/:id',
        schema: {
            description: 'Remove a not-installed app from the list — an installed one has to be uninstalled first',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().removeApp(request.params.id, request.User);
                reply.status(200).send(result);
            });
        },
    });

    fastify.route({
        method: 'GET',
        url: '/api/apps/schema',
        schema: {
            tags: ['apps'],
            description: 'Get app schema',
            response: 200,
            security: authorizedSecurity,
        },
        handler: async function (request, reply) {
            const bundles = await AppResolver.getInstance().getAppSchema(request.User);
            reply.status(200).send(bundles);
        }
    });
}
