import type { FastifyInstance } from 'fastify';
import CoreUpdateResolver from '../../../resolvers/CoreUpdateResolver.js';
import CoreUpdateService from '../../../system/coreUpdate/CoreUpdateService.js';
import AppError from '../../../system/apps/AppError.js';
import { replyServiceError } from './app.js';

/**
 * The core's own identity and update flow — `/api/system/*`.
 *
 * Deliberately apart from `/api/apps`: the core is not an app record, and the routes it
 * needs are few. The error protocol is the apps' (`replyServiceError`), so the web client's
 * interceptor treats both flows the same.
 */
export function routeSystemUpdate(fastify: FastifyInstance) {
    fastify.route({
        method: 'GET',
        url: '/api/system/version',
        schema: {
            description: "The running core's version and whether it manages its own container",
            tags: ['system'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (_request, reply) {
            reply.status(200).send(CoreUpdateResolver.getInstance().getVersion());
        },
    });

    fastify.route({
        method: 'GET',
        url: '/api/system/update',
        schema: {
            description: 'The core card state: identity plus a pending update, when one waits',
            tags: ['system'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            const status = await CoreUpdateResolver.getInstance().getStatus(request.User);
            reply.status(200).send(status);
        },
    });

    fastify.route({
        method: 'GET',
        url: '/api/system/update/review',
        schema: {
            description: 'What the pending core update brings — release notes and migrations; arms the consent',
            tags: ['system'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            try {
                const review = await CoreUpdateResolver.getInstance().getReview(request.User);
                reply.status(200).send(review);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route({
        method: 'POST',
        url: '/api/system/update',
        schema: {
            description: 'Apply the reviewed core update — candidate, then swap; the api restarts',
            tags: ['system'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            try {
                const result = await CoreUpdateResolver.getInstance().performUpdate(request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { mid: string } }>({
        method: 'POST',
        url: '/api/system/migrations/:mid/run',
        schema: {
            description: 'Run one migration from disk now, by its _mid — for an operator sequence that owns the order',
            tags: ['system'],
            params: {
                type: 'object',
                properties: { mid: { type: 'string' } },
            },
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            try {
                const result = await CoreUpdateResolver.getInstance().runMigration(request.params.mid, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route({
        method: 'POST',
        url: '/api/system/restart',
        schema: {
            description: "Restart the core's own container — answered first, restarted a beat later",
            tags: ['system'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            try {
                const result = await CoreUpdateResolver.getInstance().restartCore(request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Body: { token?: string; version?: string; error?: string } }>({
        method: 'POST',
        url: '/api/system/update/report',
        schema: {
            description: "The update candidate reporting its boot — token-gated, the candidate has no user",
            tags: ['system'],
            response: 200,
            body: {
                type: 'object',
                properties: {
                    token: { type: 'string' },
                    version: { type: 'string' },
                    error: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                reply.status(200).send(CoreUpdateService.getInstance().handleCandidateReport(request.body ?? {}));
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route({
        method: 'POST',
        url: '/api/system/update/check',
        schema: {
            description: 'Pull the followed core image and report whether it brings a newer version',
            tags: ['system'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            try {
                const pending = await CoreUpdateResolver.getInstance().checkForUpdate(request.User);
                reply.status(200).send(pending);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });
}
