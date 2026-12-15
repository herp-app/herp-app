import type { FastifyInstance } from "fastify";
import type { IBulkOperationRequest } from "herp-types";
import { contentTypeOf } from "herp-types";
import type { IContent } from "../../../system/content/Content.js";
import { MAX_POPULATE_PATHS } from "herp-types";
import Joi from "joi";
import ContentResolver, { MAX_POPULATE_LEVEL } from "../../../resolvers/ContentResolver.js";

/**
 * @file The REST routes of content records. They list, read, create, update and delete records,
 * and serve the filter schema, the effective schema, the hids of a filter and the bulk operations
 * of an entity. A read's populateLevel above MAX_POPULATE_LEVEL is refused with 400 by the query
 * schema, and so are more than MAX_POPULATE_PATHS populate paths (from herp-types, which the mcp
 * app checks too). A path itself may have any number of parts: documents, blocks and lists are
 * parts too (`deep.a.b.c.d.list` names one reference). The web asks every prefix of an output path,
 * the mcp app the prefixes its field-type filter keeps. populateByPath bounds what the paths place
 * by the depth (MAX_VALUE_DEPTH), by MAX_POPULATE_PATHS (a hid is expanded for free once per asked
 * path below it) and, for any other expansion again, by its budgets.
 */

/** One populate path (`positions.article.group`); an empty value asks for nothing. */
const POPULATE_PATH = { type: "string" };

/** The populate query of a content read: one path, or a list of at most MAX_POPULATE_PATHS paths. */
const POPULATE_QUERY = { anyOf: [POPULATE_PATH, { type: "array", items: POPULATE_PATH, maxItems: MAX_POPULATE_PATHS }] };

/**
 * @file REST routes of content records: list, read, a record's effective field schema, create,
 * update (optionally without a version, which the resolver grants only to holders of the special
 * permission), delete, filter and bulk schemas, hids and bulk operations. A create, update or delete
 * may ask to start no workflow (`skipWorkflowTriggering`), again granted by the resolver only to
 * holders of the special permission. An update may ask to keep the record's editor and save time
 * (`keepAuditFields`), granted only to holders of the audit-field override. Every route only hands
 * the request to ContentResolver, which checks the permissions.
 */

/** Upper bound of one content page over the API (the UI offers up to 500). */
const MAX_LIST_LIMIT = 500;

/** The query of a create or delete: only the flag to start no workflow. */
const SKIP_WORKFLOW_TRIGGERING_QUERY = {
    type: "object",
    properties: {
        skipWorkflowTriggering: { type: "boolean" },
    },
};

/** The route description of the flag to start no workflow, for the write's action. */
const SKIP_WORKFLOW_TRIGGERING_NOTE = (action: "create" | "update" | "delete"): string =>
    `\`skipWorkflowTriggering=true\` starts no workflow for the write — refused unless the caller holds the special permission Special__content__skipWorkflowTriggering (${action}).`;

/** The resolver's request to start no workflow, from the query: the resolver decides whether the caller may. */
function skipWorkflowTriggeringOf(query: { skipWorkflowTriggering?: boolean }): { requestedSkipWorkflowTriggering?: true } {
    return query.skipWorkflowTriggering === true ? { requestedSkipWorkflowTriggering: true } : {};
}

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
                    populate: POPULATE_QUERY,
                    populateLevel: { type: "number", maximum: MAX_POPULATE_LEVEL },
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
            // A caller cannot ask for more than a page of the largest UI size.
            const limit = request.query.limit ? Math.min(request.query.limit, MAX_LIST_LIMIT) : undefined;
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
            if (!id.startsWith(`${contentTypeOf(bundleName, entityName)}.`)) {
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
                    populate: POPULATE_QUERY,
                    populateLevel: { type: "number", maximum: MAX_POPULATE_LEVEL },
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

    fastify.route<{Params: { bundleName: string; entityName: string; }, Querystring: { skipWorkflowTriggering?: boolean }}>({
        method: 'POST',
        url: '/api/content/:bundleName/:entityName',
        schema: {
            description: `Create a content with bundle and entity combination. ${SKIP_WORKFLOW_TRIGGERING_NOTE("create")}`,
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
            querystring: SKIP_WORKFLOW_TRIGGERING_QUERY,
            body: {},
        },
        handler: async function (request, reply) {
            const content = await ContentResolver.getInstance().createContent({
                user: request.User, bundle: request.params.bundleName, entity: request.params.entityName, content: request.body as IContent, tenant: request.tenant,
                ...skipWorkflowTriggeringOf(request.query),
            });
            reply.status(200).send(content);
        }
    });


    fastify.route<{Params: { bundleName: string; entityName: string; id: string; }, Querystring: { skipVersion?: boolean, skipWorkflowTriggering?: boolean, keepAuditFields?: boolean }}>({
        method: 'PUT',
        url: '/api/content/:bundleName/:entityName/:id',
        schema: {
            description: `Update a content entry with bundle, entity and id combination. \`skipVersion=true\` records no version for the write — refused unless the caller holds the special permission Special__content__skipVersion (update). ${SKIP_WORKFLOW_TRIGGERING_NOTE("update")} \`keepAuditFields=true\` leaves the record's updatedBy and updatedAt as they are (a replayed value in the body still wins) — refused unless the caller holds the special permission Special__content__createdFields (update).`,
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
                    skipVersion: { type: "boolean" },
                    skipWorkflowTriggering: { type: "boolean" },
                    keepAuditFields: { type: "boolean" },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            if (request.params.id) {
                // The resolver decides whether the caller may skip the version or the workflows, or keep the audit fields.
                const content = await ContentResolver.getInstance().updateContent({
                    user: request.User, bundle: request.params.bundleName, entity: request.params.entityName, id: request.params.id,
                    content: request.body as Partial<IContent>, tenant: request.tenant,
                    ...(request.query.skipVersion === true ? { requestedSkipVersion: true } : {}),
                    ...skipWorkflowTriggeringOf(request.query),
                    ...(request.query.keepAuditFields === true ? { requestedKeepAuditFields: true } : {}),
                });
                reply.status(200).send(content);
            }
        }
    });


    fastify.route<{Params: { bundleName: string; entityName: string; id: string; }, Querystring: { skipWorkflowTriggering?: boolean }}>({
        method: 'DELETE',
        url: '/api/content/:bundleName/:entityName/:id',
        schema: {
            description: `Deletes a content entry with a bundle, entity and id combination. ${SKIP_WORKFLOW_TRIGGERING_NOTE("delete")}`,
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
            querystring: SKIP_WORKFLOW_TRIGGERING_QUERY,
        },
        handler: async function (request, reply) {
            const content = await ContentResolver.getInstance().deleteContent({
                user: request.User, bundle: request.params.bundleName, entity: request.params.entityName, id: request.params.id, tenant: request.tenant,
                ...skipWorkflowTriggeringOf(request.query),
            });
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


    fastify.route<{Params: { bundleName: string; entityName: string; }, Querystring: { limit?: number, sort?: string, filter?: string, q?: string }}>({
        method: 'GET',
        url: '/api/content/:bundleName/:entityName/hids',
        schema: {
            description: 'The hids of all contents a filter matches (same filter/search/sort semantics as the list, capped) — backs "select all matching" in views.',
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
                    limit: { type: "number" },
                    sort: { type: "string" },
                    filter: { type: "string"},
                    q: { type: "string" },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const sort = request.query.sort ? JSON.parse(request.query.sort) : undefined;
            if (sort) {
                Joi.assert(sort, Joi.object().pattern(Joi.string(), Joi.number().valid(1, -1)));
            }
            const result = await ContentResolver.getInstance().findContentHids({
                user: request.User,
                bundle: request.params.bundleName,
                entity: request.params.entityName,
                filter: request.query.filter ? JSON.parse(request.query.filter) : undefined,
                q: request.query.q,
                sort,
                limit: request.query.limit,
                tenant: request.tenant,
            });
            reply.status(200).send(result);
        }
    });

    fastify.route<{Params: { bundleName: string; entityName: string; }}>({
        method: 'GET',
        url: '/api/content/:bundleName/:entityName/bulk-schema',
        schema: {
            description: 'The bulk-operation schema of a content type: one block per editable field whose sub-fields are the offered operations.',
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
        },
        handler: async function (request, reply) {
            const schema = await ContentResolver.getInstance().getBulkSchema({
                user: request.User,
                bundle: request.params.bundleName,
                entity: request.params.entityName,
            });
            reply.status(200).send(schema);
        }
    });

    fastify.route<{Params: { bundleName: string; entityName: string; }, Body: IBulkOperationRequest}>({
        method: 'POST',
        url: '/api/content/:bundleName/:entityName/bulk',
        schema: {
            description: 'Apply the same field operations to many contents, or delete them (`action: "delete"`). `dryRun` previews a sample without writing; otherwise the run starts and answers with its id — progress is published on the bulkOperation/<runId> shared document.',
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
            body: {
                type: 'object',
                properties: {
                    action: { type: "string", enum: ["update", "delete"] },
                    hids: { type: "array", items: { type: "string" } },
                    operations: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                field: { type: "string" },
                                operation: { type: "string" },
                                value: {},
                            },
                            required: ["field", "operation"],
                        },
                    },
                    dryRun: { type: "boolean" },
                    sample: { type: "number" },
                    runId: { type: "string", pattern: "^[A-Za-z0-9_-]{8,64}$" },
                },
                required: ["hids", "dryRun"],
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const result = await ContentResolver.getInstance().bulkOperation({
                user: request.User,
                bundle: request.params.bundleName,
                entity: request.params.entityName,
                request: request.body,
                tenant: request.tenant,
            });
            reply.status(request.body.dryRun ? 200 : 202).send(result);
        }
    });

}