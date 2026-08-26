import type { FastifyInstance } from "fastify";
import type { IContent } from "../../../system/content/Content.js";
import Joi from "joi";
import ContentResolver from "../../../resolvers/ContentResolver.js";

export function routeContent(fastify: FastifyInstance) {
    // Login
    fastify.route<{Params: { bundleName: string; entityName: string; }, Querystring: {populate: string | string[], populateLevel: number; limit: number, skip: number, sort: string, filter: string, q: string }}>({
        method: 'GET',
        url: '/api/content/:bundleName/:entityName',
        schema: {
            description: 'Get all contents of a bundle and entity combination',
            tags: ['content'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    bundleName: { type: "string"},
                    entityName: { type: "string"},
                },
                additionalProperties: false
            },
            querystring: {
                type: 'object',
                properties: {
                    populate: {anyOf: [{type: "string"}, {type: "array", items: {type: "string"}}]},
                    populateLevel: { type: "number" },
                    limit: { type: "number" },
                    skip: { type: "number" },
                    sort: { type: "string" },
                    filter: { type: "string"},
                    q: { type: "string" },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const populate = request.query.populate ? Array.isArray(request.query.populate) ? request.query.populate : [request.query.populate] : undefined;
            const populateLevel = request.query.populateLevel ? request.query.populateLevel : undefined;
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
            
            const contents = await ContentResolver.getInstance().findContent({
                user: request.User,
                bundle: request.params.bundleName,
                entity: request.params.entityName,
                populate,
                populateLevel,
                limit,
                skip,
                sort: sort.value,
                filter,
                q: request.query.q,
                tenant: request.tenant,
            });
            
            reply.status(200).send({
                data: contents.data,
                length: contents.length,
                limit,
                skip,
            });
        }
    });


    fastify.route<{Params: { bundleName: string; entityName: string; id: string; fieldName: string; }}>({
        method: 'GET',
        url: '/api/content/:bundleName/:entityName/:id/schema/:fieldName',
        schema: {
            description: 'Effective schema of a dynamicDocumentSchema field on one record: its own entries composed with what it inherits',
            tags: ['content'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    bundleName: { type: "string"},
                    entityName: { type: "string"},
                    id: { type: "string"},
                    fieldName: { type: "string"},
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            // The id carries its own type — a URL whose segments do not match it
            // would otherwise silently serve whatever record the hid names.
            const { bundleName, entityName, id } = request.params;
            if (!id.startsWith(`Content__${bundleName}__${entityName}.`)) {
                reply.status(404).send({ message: `The id does not belong to "${bundleName}/${entityName}".` });
                return;
            }
            const result = await ContentResolver.getInstance().getEffectiveSchema({
                user: request.User,
                hid: request.params.id,
                fieldName: request.params.fieldName,
            });
            reply.status(200).send(result);
        }
    });


    fastify.route<{Params: { bundleName: string; entityName: string; id: string; }, Querystring: {populate: string | string[]; populateLevel: number; }}>({
        method: 'GET',
        url: '/api/content/:bundleName/:entityName/:id',
        schema: {
            description: 'Get a content entry with a bundle, entity and id combination',
            tags: ['content'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    bundleName: { type: "string"},
                    entityName: { type: "string"},
                    id: { type: "string"}
                },
                additionalProperties: false
            },
            querystring: {
                type: 'object',
                properties: {
                    populate: {anyOf: [{type: "string"}, {type: "array", items: {type: "string"}}]},
                    populateLevel: { type: "number" },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const populate = request.query.populate ? Array.isArray(request.query.populate) ? request.query.populate : [request.query.populate] : undefined;
            const populateLevel = request.query.populateLevel ? request.query.populateLevel : undefined;
            const content = await ContentResolver.getInstance().getContentById({
                user: request.User,
                bundle: request.params.bundleName,
                entity: request.params.entityName,
                id: request.params.id,
                tenant: request.tenant,
                populate,
                populateLevel,
            });
            reply.status(200).send(content);
        }
    });

    fastify.route<{Params: { bundleName: string; entityName: string; }}>({
        method: 'POST',
        url: '/api/content/:bundleName/:entityName',
        schema: {
            description: 'Create a content with bundle and entity combination',
            tags: ['content'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    bundleName: { type: "string"},
                    entityName: { type: "string"},
                },
                additionalProperties: false
            },
            body: {},
        },
        handler: async function (request, reply) {
            const content = await ContentResolver.getInstance().createContent({user: request.User, bundle: request.params.bundleName, entity: request.params.entityName, content: request.body as IContent, tenant: request.tenant});
            reply.status(200).send(content);
        }
    });


    fastify.route<{Params: { bundleName: string; entityName: string; id: string; }}>({
        method: 'PUT',
        url: '/api/content/:bundleName/:entityName/:id',
        schema: {
            description: 'Update a content entry with bundle, entity and id combination',
            tags: ['content'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ],
              params: {
                type: 'object',
                properties: {
                    bundleName: { type: "string"},
                    entityName: { type: "string"},
                    id: { type: "string"}
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            if (request.params.id) {
                const content = await ContentResolver.getInstance().updateContent({user: request.User, bundle: request.params.bundleName, entity: request.params.entityName, id: request.params.id, content: request.body as Partial<IContent>, tenant: request.tenant});
                reply.status(200).send(content);
            }
        }
    });


    fastify.route<{Params: { bundleName: string; entityName: string; id: string; }}>({
        method: 'DELETE',
        url: '/api/content/:bundleName/:entityName/:id',
        schema: {
            description: 'Deletes a content entry with a bundle, entity and id combination',
            tags: ['content'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    bundleName: { type: "string"},
                    entityName: { type: "string"},
                    id: { type: "string"}
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const content = await ContentResolver.getInstance().deleteContent({user: request.User, bundle: request.params.bundleName, entity: request.params.entityName, id: request.params.id, tenant: request.tenant});
            reply.status(200).send(content);
        }
    });

    fastify.route<{Params: { bundleName: string; entityName: string; }, Querystring: { source?: string }}>({
        method: 'GET',
        url: '/api/content/:bundleName/:entityName/filter-schema',
        schema: {
            description: 'Get the filter schema for a content type. `source` scopes the runtime-schema attribute filters to ONE source record instead of the type-level aggregate.',
            tags: ['content'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    bundleName: { type: "string"},
                    entityName: { type: "string"},
                },
                additionalProperties: false
            },
            querystring: {
                type: 'object',
                properties: {
                    source: { type: "string", pattern: "^Content__[A-Za-z0-9_-]+__[A-Za-z0-9_-]+\\.[0-9a-f]{24}$" },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const filterSchema = await ContentResolver.getInstance().getFilterSchema({
                user: request.User,
                bundle: request.params.bundleName,
                entity: request.params.entityName,
                source: request.query.source,
            });
            reply.status(200).send(filterSchema);
        }
    });

}