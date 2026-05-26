import type { FastifyInstance } from 'fastify';
import NodeResolver from '../../../resolvers/NodeResolver.js';
import Joi from "joi";

export function routeNodes(fastify: FastifyInstance) {
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/nodes',
        schema: {
            description: 'Get all nodes',
            tags: ['workflows'],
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
                    filter: { type: "string"},
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const limit = request.query.limit ? request.query.limit : undefined;
            const skip = request.query.skip ? request.query.skip : undefined;
            const filter = request.query.filter ? JSON.parse(request.query.filter) : undefined;
            const sortRaw = request.query.sort ? JSON.parse(request.query.sort) : undefined;
            const sortValidator = Joi.object().pattern(
                /^/,
                Joi.number().valid(-1, 1).required(),
            ).optional();
            const sort = sortValidator.validate(sortRaw);
            if (sort.error) {
                throw sort.error;
            }

            const nodes = await NodeResolver.getInstance().getNodes({
                user: request.User, 
                limit, 
                skip, 
                sort: sort.value,
                filter,
            });
            
            reply.status(200).send(nodes);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/nodes/:id',
        schema: {
            description: 'Get an node by id',
            tags: ['workflows'],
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
            const field = await NodeResolver.getInstance().getNodeById(request.User, request.params.id);
            reply.status(200).send(field);
        },
    });
}
