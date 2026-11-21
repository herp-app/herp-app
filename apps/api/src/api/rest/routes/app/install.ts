import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import AppError from '../../../../system/apps/AppError.js';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';

/**
 * @file App routes of the installation: the check before the install, the install (with an
 * optional body that chooses the optional sidecars and whether the default user role gets what the
 * app asks for it), the uninstall, and the repair that applies
 * the delivered configuration again.
 */

export function routeAppInstall(fastify: FastifyInstance) {
    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/install/:id',
        schema: {
            description: 'Check installation for an app',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            try {
                const apps = await AppResolver.getInstance().getInstallInfos(request.params.id, request.User);
                reply.status(200).send(apps);
            } catch (e) {
                if (e instanceof AppError) {
                    // The app is unreachable — an expected condition the install card handles
                    // inline. 503 (app unavailable) with readableOnUi:false: the client
                    // interceptor now honours that on 5xx too, so no toast; the card renders the reason.
                    reply.status(503).send({ message: e.message, readableOnUi: false });
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string }; Body: { sidecars?: Record<string, boolean>; userRolePermissions?: boolean } | undefined }>({
        method: 'POST',
        url: '/api/apps/install/:id',
        schema: {
            description: 'Install an app. The optional body chooses which optional sidecars run: { sidecars: { <name>: true | false } }. A sidecar without an entry follows its default. { userRolePermissions: false } keeps the permissions the app asks for the default user role from being granted.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            body: {
                type: ['object', 'null'],
                properties: {
                    sidecars: {
                        type: 'object',
                        additionalProperties: { type: 'boolean' },
                    },
                    userRolePermissions: { type: 'boolean' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            // An app's refusal (not reviewed yet, a checksum that no longer matches, the app
            // unreachable) is an answer with a reason the install wizard shows, not a 500.
            await withAppError(reply, async () => {
                const { sidecars, userRolePermissions } = request.body ?? {};
                const options = sidecars || userRolePermissions !== undefined
                    ? { ...(sidecars ? { sidecars } : {}), ...(userRolePermissions !== undefined ? { userRolePermissions } : {}) }
                    : undefined;
                const apps = await AppResolver.getInstance().installApp(request.params.id, request.User, options);
                reply.status(200).send(apps);
            });
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/apps/:id/uninstall',
        schema: {
            description: 'Uninstall the app: container, credentials, user, role and api keys go; configuration, migrations and data stay. The record remains for a reinstall.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().uninstallApp(request.params.id, request.User);
                reply.status(200).send(result);
            });
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/apps/:id/reapply-configuration',
        schema: {
            description: 'Re-apply the delivered configuration under the consent on record — drift repair, refused when the package changed',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().reapplyConfiguration(request.params.id, request.User);
                reply.status(200).send(result);
            });
        },
    });
}
