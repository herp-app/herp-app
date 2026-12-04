import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import type { IAppUpdateOptions } from 'herp-types';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';
import { chosenFeaturesOf, featuresQuerySchema, featuresSchema, refuseLooseBody, refuseLooseQuery, type IFeaturesQuery } from './features.js';

/**
 * @file App routes of the app update: the review of a pending update (with an optional query
 * `features`, the features to switch on with it), the update itself (with an optional body
 * { features }), the pending updates of all apps or of one app, and the manual check for a newer
 * version.
 */

export function routeAppUpdate(fastify: FastifyInstance) {
    fastify.route<{ Params: { id: string }; Querystring: IFeaturesQuery }>({
        method: 'GET',
        url: '/api/apps/:id/update/review',
        schema: {
            description: 'What a pending update would apply — describes the new package, not the running app, and arms the consent for installing it. The optional query features=<Feature hid> (repeated) switches these features on with it.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            querystring: featuresQuerySchema,
        },
        preValidation: refuseLooseQuery(),
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const update = await AppResolver.getInstance().getUpdateInfos(request.params.id, request.User, chosenFeaturesOf(request.query));
                reply.status(200).send(update);
            });
        },
    });

    fastify.route<{ Params: { id: string }; Body: IAppUpdateOptions | undefined }>({
        method: 'POST',
        url: '/api/apps/:id/update',
        schema: {
            description: 'Apply the reviewed update: configuration, the migrations between the installed and the new version, permissions, and the container swap. The optional body { features: [<Feature hid>, …] } switches these features on with it; they run no migration. It may switch on features of other installed apps that the chosen units require: the review lists them under alsoActivates.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            body: {
                type: ['object', 'null'],
                properties: {
                    features: featuresSchema,
                },
                additionalProperties: false,
            },
        },
        preValidation: refuseLooseBody(['features']),
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const features = request.body?.features;
                const result = await AppResolver.getInstance().updateApp(request.params.id, request.User, features ? { features } : undefined);
                reply.status(200).send(result);
            });
        },
    });

    fastify.route({
        method: 'GET',
        url: '/api/apps/updates',
        schema: {
            description: 'Pending updates across all installed apps — read-only, the list badge\'s feed; discovery itself is the hourly sweep or the manual check',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().getPendingUpdates(request.User);
                reply.status(200).send(result);
            });
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/update',
        schema: {
            description: 'Whether a newer version is waiting to be installed — read-only, unlike the update review, which records the operator\'s consent',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const pending = await AppResolver.getInstance().getPendingUpdate(request.params.id, request.User);
                // Always 200: "nothing pending" is the normal answer, not a failure, and a polling
                // card should not have to tell a 404 from an app that disappeared.
                reply.status(200).send(pending);
            });
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/apps/:id/update/check',
        schema: {
            description: 'Fetch the app image again and report whether it brings a newer version. Nothing is started.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const pending = await AppResolver.getInstance().checkForUpdate(request.params.id, request.User);
                reply.status(200).send(pending);
            });
        },
    });
}
