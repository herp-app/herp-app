import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import type { IAppInstallOptions } from 'herp-types';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';
import { chosenFeaturesOf, featuresQuerySchema, featuresSchema, refuseLooseBody, refuseLooseQuery, type IFeaturesQuery } from './features.js';

/**
 * @file App routes of the installation: the check before the install (with an optional query
 * `features`, the choice of features to review), the install (with an optional body that chooses
 * the optional sidecars, whether the default user role gets what the app asks for it, and the
 * features to switch on), the uninstall, and the repair that applies the delivered configuration
 * again.
 */

export function routeAppInstall(fastify: FastifyInstance) {
    fastify.route<{ Params: { id: string }; Querystring: IFeaturesQuery }>({
        method: 'GET',
        url: '/api/apps/install/:id',
        schema: {
            description: 'Check installation for an app. The optional query features=<Feature hid> (repeated) reviews that choice of features; without it the features on by default, and features= (empty) none.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            querystring: featuresQuerySchema,
        },
        preValidation: refuseLooseQuery(),
        handler: async function (request, reply) {
            // An unreachable app answers 503, a refused review (a choice or a package that cannot
            // be delivered, an app not registered) 400. Both carry the reason the wizard shows.
            await withAppError(reply, async () => {
                const apps = await AppResolver.getInstance().getInstallInfos(request.params.id, request.User, chosenFeaturesOf(request.query));
                reply.status(200).send(apps);
            });
        },
    });

    fastify.route<{ Params: { id: string }; Body: IAppInstallOptions | undefined }>({
        method: 'POST',
        url: '/api/apps/install/:id',
        schema: {
            description: 'Install an app. The optional body chooses which optional sidecars run: { sidecars: { <name>: true | false } }. A sidecar without an entry follows its default. { userRolePermissions: false } keeps the permissions the app asks for the default user role from being granted. { features: [<Feature hid>, …] } switches these features on; without it the features on by default, and [] none. It may switch on features of other installed apps that the chosen units require: the review lists them under alsoActivates.',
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
                    features: featuresSchema,
                },
                additionalProperties: false,
            },
        },
        preValidation: refuseLooseBody(['sidecars', 'userRolePermissions', 'features']),
        handler: async function (request, reply) {
            // An app's refusal (not reviewed yet, a checksum that no longer matches, the app
            // unreachable) is an answer with a reason the install wizard shows, not a 500.
            await withAppError(reply, async () => {
                const { sidecars, userRolePermissions, features } = request.body ?? {};
                const options = sidecars || userRolePermissions !== undefined || features
                    ? {
                        ...(sidecars ? { sidecars } : {}),
                        ...(userRolePermissions !== undefined ? { userRolePermissions } : {}),
                        ...(features ? { features } : {}),
                    }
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
