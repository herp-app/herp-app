import type { FastifyInstance } from 'fastify';
import type { IAppSettingsUpdate } from 'herp-types';
import AppResolver from '../../../../resolvers/AppResolver.js';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';

/**
 * @file App routes of the app settings. Holders of the right App settings read and save them under
 * `/api/apps/:id/settings`. An app reads its own under `/api/apps/self/settings` with its api key.
 * That route needs credentials like every other one. It is not under the public
 * `/api/apps/register` prefix and not on the allowlist of the cloud tunnel.
 */

export function routeAppSettings(fastify: FastifyInstance) {
    // Static `self` wins over the `:id` parameter in the router; declared first all the same, so
    // reading the file says the same thing the router does.
    fastify.route({
        method: 'GET',
        url: '/api/apps/self/settings',
        schema: {
            description: 'The calling app\'s own settings: the stored values with schema defaults, and its secret settings in plain text. Only for an installed app, authenticated by its own api key.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
        },
        handler: async function (request, reply) {
            reply.header('cache-control', 'no-store');
            // AppError: stored settings that do not fit the schema: the reason, already logged once.
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().getOwnSettings(request.User, request.credential);
                if ('refused' in result) {
                    // A person's session or someone else's key: 403. An app that is no longer
                    // installed holds a credential that should not exist: 401.
                    reply.status(result.refused === 'notInstalled' ? 401 : 403).send({ reason: result.refused, readableOnUi: false });
                    return;
                }
                reply.status(200).send(result);
            });
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/settings',
        schema: {
            description: 'The app\'s settings for the admin form: the schema with populated widgets and the values, plus the path and rule the stored values break when they do not fit. A secret setting shows only its status. Needs the right App settings.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            const result = await AppResolver.getInstance().getSettings(request.params.id, request.User);
            reply.header('cache-control', 'no-store');
            reply.status(200).send(result);
        },
    });

    fastify.route<{ Params: { id: string }; Body: IAppSettingsUpdate }>({
        method: 'PUT',
        url: '/api/apps/:id/settings',
        schema: {
            description: 'Save the app\'s settings — the whole document; the last write wins. A secret setting takes { $secret: "set", value } or { $secret: "clear" }; its status or nothing keeps it. Needs the right App settings.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            body: {
                type: 'object',
                properties: {
                    values: { type: 'object' },
                },
                required: ['values'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            // AppError: an app that declares no settings.
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().setSettings(request.params.id, request.body, request.User);
                reply.header('cache-control', 'no-store');
                reply.status(200).send(result);
            });
        },
    });
}
