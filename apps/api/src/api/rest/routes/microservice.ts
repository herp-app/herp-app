import type { FastifyInstance } from 'fastify';
import type { IMicroservice } from '../../../system/microservices/Microservice.js';
import MicroserviceResolver from '../../../resolvers/MicroserviceResolver.js';
import { buildQueryParameters } from '../../../system/utils/query/QueryUtils.js';
import ServiceError from '../../../system/microservices/ServiceError.js';

export function routeMicroservices(fastify: FastifyInstance) {
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/services',
        schema: {
            description: 'Get a list of all services',
            tags: ['microservices'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            querystring: {
                type: 'object',
                properties: {
                    limit: { type: "number" },
                    skip: { type: "number" },
                    sort: { type: "string" },
                    filter: { type: "string" },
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
            });
            const microservices = await MicroserviceResolver.getInstance().getMicroservices({
                user: request.User,
                ...queryParams,   
            });
            reply.status(200).send({
                data: microservices.data,
                length: microservices.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        },
    });
   
    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/services/:id',
        schema: {
            description: 'Get a list of all services',
            tags: ['microservices'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string"}
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const service = await MicroserviceResolver.getInstance().getServiceById(request.params.id, request.User);
            reply.status(200).send(service);
        },
    });

    fastify.route({
        method: 'POST',
        url: '/api/services/register',
        schema: {
            description: 'Registers a new microservice',
            tags: ['microservices'],
            response: 200,
        },
        handler: async function (request, reply) {
            const microservices = await MicroserviceResolver.getInstance().registerMicroservice({...request.body as IMicroservice, type: "microservice"}, request.User);
            reply.status(200).send(microservices);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/services/install/:id',
        schema: {
            description: 'Check installation for a microservice',
            tags: ['microservices'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            try {
                const microservices = await MicroserviceResolver.getInstance().getInstallInfos(request.params.id, request.User);
                reply.status(200).send(microservices);
            } catch (e) {
                if (e instanceof ServiceError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/services/install/:id',
        schema: {
            description: 'Install a microservice',
            tags: ['microservices'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const microservices = await MicroserviceResolver.getInstance().installMicroservice(request.params.id, request.User);
            reply.status(200).send(microservices);
        },
    });


    fastify.route<{ Params: { id: string; taskName: string } }>({
        method: 'GET',
        url: '/api/services/:id/task/:taskName',
        schema: {
            description: 'Get status of a task',
            tags: ['microservices'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    taskName: { type: 'string' },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            try {
                const microservices = await MicroserviceResolver.getInstance().getTaskStatus(request.params.id, request.params.taskName, request.User);
                reply.status(200).send(microservices);
            } catch (e) {
                if (e instanceof ServiceError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });


    fastify.route<{ Params: { id: string; taskName: string } }>({
        method: 'POST',
        url: '/api/services/:id/task/:taskName',
        schema: {
            description: 'Get status of a task',
            tags: ['microservices'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    taskName: { type: 'string' },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            try {
                const microservices = await MicroserviceResolver.getInstance().startTask(request.params.id, request.params.taskName, request.User);
                reply.status(200).send(microservices);
            } catch (e) {
                if (e instanceof ServiceError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });


    fastify.route({
        method: 'GET',
        url: '/api/services/schema',
        schema: {
            tags: ['microservices'],
            description: 'Get microservice schema',
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const bundles = await MicroserviceResolver.getInstance().getMicroserviceSchema(request.User);
            reply.status(200).send(bundles);
        }
    });
}
