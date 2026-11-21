import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import AppError from '../../../../system/apps/AppError.js';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';

/**
 * @file App routes of the container of a managed app: redeploy, the live container state, the
 * container log, the health probe, and start, stop and restart.
 *
 * The container log (`GET /api/apps/:id/logs`) needs the right App logs. It is never cached, and
 * the tail is kept between 1 and 5000 lines ({@link clampLogTail}).
 */

/** The most lines one read of a container log answers, and how many when the client says nothing. */
export const MAX_LOG_TAIL = 5000;
export const DEFAULT_LOG_TAIL = 200;

/** A tail the server answers: a whole number between 1 and {@link MAX_LOG_TAIL}. */
export function clampLogTail(tail: number | undefined): number {
    if (tail === undefined) {
        return DEFAULT_LOG_TAIL;
    }
    return Math.min(MAX_LOG_TAIL, Math.max(1, Math.trunc(tail)));
}

export function routeAppContainer(fastify: FastifyInstance) {
    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/apps/:id/redeploy',
        schema: {
            description: 'Recreate the managed container from the image as it is on this host — the developer loop for a rebuild under the same version',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().redeployApp(request.params.id, request.User);
                reply.status(200).send(result);
            });
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/container',
        schema: {
            description: 'Live docker container state of a managed app (for periodic polling)',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            const state = await AppResolver.getInstance().getContainerState(request.params.id, request.User);
            reply.status(200).send(state);
        },
    });

    fastify.route<{ Params: { id: string }; Querystring: { tail?: number; since?: string; container?: 'app' } }>({
        method: 'GET',
        url: '/api/apps/:id/logs',
        schema: {
            description: 'The container log of a managed app, oldest line first, as `{ data, length }` of `IAppLogLine`. `tail` is kept between 1 and 5000 (200 when not sent). `since` is the time of the last line the client has. That line comes again and the client drops it. Only the app container can be read for now. Needs the right App logs.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            querystring: {
                type: 'object',
                properties: {
                    tail: { type: 'integer' },
                    since: { type: 'string' },
                    container: { type: 'string', enum: ['app'] },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const { tail, since } = request.query;
            // AppError: an app without a container, a since that is no time, a log that cannot be read.
            await withAppError(reply, async () => {
                const logs = await AppResolver.getInstance().getLogs(
                    request.params.id,
                    since === undefined ? { tail: clampLogTail(tail) } : { tail: clampLogTail(tail), since },
                    request.User,
                );
                reply.header('cache-control', 'no-store');
                reply.status(200).send(logs);
            });
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/health',
        schema: {
            description: 'On-demand liveness probe of a registered app',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
        },
        handler: async function (request, reply) {
            // checkHealth never throws on a dead app — it returns
            // {online:false,...}. So this always answers 200 with the
            // structured status; the UI decides how to render offline.
            const status = await AppResolver.getInstance().checkHealth(request.params.id, request.User);
            reply.status(200).send(status);
        },
    });

    // Container lifecycle for core-managed apps — same shape, one handler per action.
    const lifecycleActions = ['start', 'stop', 'restart'] as const;
    for (const action of lifecycleActions) {
        fastify.route<{ Params: { id: string } }>({
            method: 'POST',
            url: `/api/apps/:id/${action}`,
            schema: {
                description: `${action[0].toUpperCase()}${action.slice(1)} a managed app container`,
                tags: ['apps'],
                response: 200,
                security: authorizedSecurity,
                params: idParamsSchema,
            },
            handler: async function (request, reply) {
                try {
                    const resolver = AppResolver.getInstance();
                    const id = request.params.id;
                    const app =
                        action === 'start' ? await resolver.startApp(id, request.User)
                            : action === 'stop' ? await resolver.stopApp(id, request.User)
                                : await resolver.restartApp(id, request.User);
                    reply.status(200).send(app);
                } catch (e) {
                    if (e instanceof AppError) {
                        e.statusCode = e.status === 'badData' ? 400 : 503;
                        throw e;
                    }
                    throw e;
                }
            },
        });
    }
}
