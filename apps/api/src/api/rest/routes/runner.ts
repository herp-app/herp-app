import type { FastifyInstance } from 'fastify';
import RunnerService from '../../../system/workflowsExecution/runner/RunnerService.js';

export function routeRunner(fastify: FastifyInstance) {
    fastify.route({
        method: 'GET',
        url: '/api/startRunner',
        schema: {
            description: 'Starts the runner to process the workflow jobs',
            tags: ['runner'],
            response: 200,
        },
        handler: async function (request, reply) {
            RunnerService.getInstance().execute();
            reply.status(200).send();
        },
    });
}
