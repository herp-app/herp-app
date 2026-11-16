import type { FastifyInstance } from 'fastify';
import AppResolver from '../../../../resolvers/AppResolver.js';
import AppError from '../../../../system/apps/AppError.js';
import { authorizedSecurity } from './shared.js';

/**
 * @file App routes of the tasks of an app: read the status of a task and start a task. An app's
 * refusal (AppError) is answered as 503 by the general error handling.
 */

/** Schema of the params of the task routes. */
const taskParamsSchema = {
    type: 'object',
    properties: {
        id: { type: 'string' },
        taskName: { type: 'string' },
    },
    additionalProperties: false
};

export function routeAppTasks(fastify: FastifyInstance) {
    fastify.route<{ Params: { id: string; taskName: string } }>({
        method: 'GET',
        url: '/api/apps/:id/task/:taskName',
        schema: {
            description: 'Get status of a task',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: taskParamsSchema,
        },
        handler: async function (request, reply) {
            try {
                const apps = await AppResolver.getInstance().getTaskStatus(request.params.id, request.params.taskName, request.User);
                reply.status(200).send(apps);
            } catch (e) {
                if (e instanceof AppError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string; taskName: string } }>({
        method: 'POST',
        url: '/api/apps/:id/task/:taskName',
        schema: {
            description: 'Get status of a task',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: taskParamsSchema,
        },
        handler: async function (request, reply) {
            try {
                const apps = await AppResolver.getInstance().startTask(request.params.id, request.params.taskName, request.User);
                reply.status(200).send(apps);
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
