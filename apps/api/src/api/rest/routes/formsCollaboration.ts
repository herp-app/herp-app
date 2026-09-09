import type { FastifyInstance } from "fastify";
import type { IValues } from "../../../system/fields/BaseCollection.js";
import FormCollaborationService from "../../../system/formsCollaboration/FormCollaborationService.js";
import FormCollaborationResolver from "../../../resolvers/FormCollaborationResolver.js";

export function routeFormsCollaboration(fastify: FastifyInstance) {


    // Get all Formcollaborations with bundle and entity combination
    fastify.route<{Params: { bundleName: string, entityName: string }}>({
        method: 'GET',
        url: '/api/formsCollaboration/:bundleName/:entityName',
        schema: {
            description: 'Get all active collaborations',
            tags: ['formsCollaboration'],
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
            const {bundleName, entityName} = request.params;

            const output = await FormCollaborationResolver.getInstance().getCollaborationsIdsByBundleAndEntityNames({
                user: request.User,
                bundleName,
                entityName,
            });

            reply.status(200).send(output);
        }
    });

    fastify.route<{Params: { collaborationId: string;}, Querystring: { expectVersion?: string }}>({
        method: 'GET',
        url: '/api/formsCollaboration/:collaborationId/values',
        schema: {
            description: 'Get Values to a collaboration and notify all participants',
            tags: ['formsCollaboration'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ],
            params: {
                type: 'object',
                properties: {
                    collaborationId: { type: "string"}
                },
                additionalProperties: false
            },
            querystring: {
                type: 'object',
                properties: {
                    expectVersion: { type: "string" }
                },
                required: [],
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const collaboration = await FormCollaborationResolver.getInstance().getCollaboration({collaborationId: request.params.collaborationId, user: request.User});
            const joinedBefore = collaboration.users.has(request.User._hid.toString());
            const userDoc = await collaboration.join(request.User);
            try {
                const expectVersionRaw = request.query.expectVersion;
                const expectVersion = expectVersionRaw ? Number(expectVersionRaw) : NaN;
                if (Number.isFinite(expectVersion) && userDoc.version < expectVersion) {
                    // Wait until the SharedDocument has caught up to the version the caller observed.
                    // Without this, the read can race the WebSocket patch and return stale data.
                    await new Promise<void>((resolve) => {
                        const timeout = setTimeout(() => {
                            userDoc.offChange(onChange);
                            resolve();
                        }, 1500);

                        const onChange = () => {
                            if (userDoc.version >= expectVersion) {
                                clearTimeout(timeout);
                                userDoc.offChange(onChange);
                                resolve();
                            }
                        };

                        userDoc.onChange(onChange);
                        if (userDoc.version >= expectVersion) {
                            clearTimeout(timeout);
                            userDoc.offChange(onChange);
                            resolve();
                        }
                    });
                }

                reply.status(200).send(userDoc.getValues());
            } finally {
                // A REST caller holds no socket: leave again, or the room keeps
                // a user forever and can never be swept. A user who also sits
                // in the room over a socket keeps that seat.
                if (!joinedBefore) userDoc.leave();
            }
        }
    });

    fastify.route<{Params: { collaborationId: string;}}>({
        method: 'PUT',
        url: '/api/formsCollaboration/:collaborationId/values',
        schema: {
            description: 'Set Values to a collaboration and notify all participants',
            tags: ['formsCollaboration'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ],
            params: {
                type: 'object',
                properties: {
                    collaborationId: { type: "string"}
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const collaboration = await FormCollaborationResolver.getInstance().getCollaboration({collaborationId: request.params.collaborationId, user: request.User});
            const joinedBefore = collaboration.users.has(request.User._hid.toString());
            const userDoc = await collaboration.join(request.User);
            try {
                await userDoc.setValues(request.body as IValues);
            } finally {
                if (!joinedBefore) userDoc.leave();
            }

            reply.status(200).send({ok: true});
        }
    });
    
}