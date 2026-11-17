import type { FastifyInstance } from "fastify";
import type { IFieldMigrationDecision } from "herp-types";
import type { IEntity } from "../../../system/entities/Entity.js";
import EntityResolver from "../../../resolvers/EntityResolver.js";
import { buildQueryParameters } from "../../../system/utils/query/QueryUtils.js";

/**
 * @file REST routes of entity configurations: list (with filter and free-text `q`),
 * read, create, update and the entity schema. Routes only call the EntityResolver.
 */

export function routeEntities(fastify: FastifyInstance) {


    // Login
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string; populate: string | string[], populateLevel: number; q: string; }}>({
        method: 'GET',
        url: '/api/entities',
        schema: {
            description: 'Get all entities',
            tags: ['entities'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            querystring: {
                type: 'object',
                properties: {
                    populate: {anyOf: [{type: "string"}, {type: "array", items: {type: "string"}}]},
                    populateLevel: { type: "number" },
                    limit: { type: "number" },
                    skip: { type: "number" },
                    sort: { type: "string" },
                    filter: { type: "string" },
                    q: { type: "string" },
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
                populate: request.query.populate,
                populateLevel: request.query.populateLevel,
                q: request.query.q,
            });

            const entities = await EntityResolver.getInstance().getEntities({
                user: request.User,
                ...queryParams,
            });
            reply.status(200).send({
                data: entities.data,
                length: entities.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/entities/:id',
        schema: {
            description: 'Get an entity by id',
            tags: ['entities'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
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
            const entity = await EntityResolver.getInstance().getEntityById(request.params.id, request.User);
            reply.status(200).send(entity);
        }
    });


    fastify.route<{Params: { bundle: string; name: string }}>({
        method: 'GET',
        url: '/api/entities/:bundle/:name',
        schema: {
            description: 'Get an entity by bundle and name',
            tags: ['entities'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    bundle: { type: "string"},
                    name: { type: "string"},
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const entity = await EntityResolver.getInstance().getEntityByBundleByName(request.params.bundle, request.params.name, request.User);
            reply.status(200).send(entity);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/entities',
        schema: {
            description: 'Create an entity',
            tags: ['entities'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const entity = await EntityResolver.getInstance().createEntity({...request.body as IEntity, type: "entity"}, request.User);
            reply.status(200).send(entity);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/entities/:id',
        schema: {
            description: 'Update an entity',
            tags: ['entities'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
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
            if (request.params.id) {
                // `__migration` is a side-band data-migration decision channel, not entity data.
                const { __migration, ...body } = (request.body ?? {}) as Partial<IEntity> & { __migration?: Array<IFieldMigrationDecision> };
                const entity = await EntityResolver.getInstance().updateEntity(request.params.id, body as Partial<IEntity>, request.User, __migration);
                reply.status(200).send(entity);
            }
        }
    });


    fastify.route({
        method: 'GET',
        url: '/api/entities/schema',
        schema: {
            tags: ['entities'],
            description: 'Get entity schema',
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const entitySchema = await EntityResolver.getInstance().getEntitySchema(request.User);
            reply.status(200).send(entitySchema);
        }
    });

    
}