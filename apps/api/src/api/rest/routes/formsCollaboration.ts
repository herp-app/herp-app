import { FastifyInstance } from "fastify";
import FormCollaborationResolver from "../../../resolvers/FormCollaborationResolver";
import { IValues } from "../../../system/fields/BaseCollection";

export function routeFormsCollaboration(fastify: FastifyInstance) {


    // Get all Formcollaborations
    fastify.route<{Params: { collaborationId: string; }}>({
        method: 'GET',
        url: '/api/formsCollaboration',
        schema: {
            description: 'Get all active collaborations',
            tags: ['formsCollaboration'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ],
        },
        handler: async function (request, reply) {
            const result = await FormCollaborationResolver.getInstance().getCollaborations(request.User);
            reply.status(200).send(result.map(entry => entry));
        }
    });

        // Get current Values
        fastify.route<{Params: { collaborationId: string; }}>({
            method: 'GET',
            url: '/api/formsCollaboration/:collaborationId',
            schema: {
                description: 'Get current values of a collaboration form',
                tags: ['formsCollaboration'],
                response: 200,
                security: [
                    {
                      "Authorization": []
                    }
                  ],
                params: {
                    collaborationId: { type: "string"}
                },
            },
            handler: async function (request, reply) {
                const result = await FormCollaborationResolver.getInstance().getFormCollaboration(request.params.collaborationId, request.User);
                reply.status(200).send(result);
            }
        });


    // Get current Values
    fastify.route<{Params: { collaborationId: string; }}>({
        method: 'GET',
        url: '/api/formsCollaboration/:collaborationId/values',
        schema: {
            description: 'Get current values of a collaboration form',
            tags: ['formsCollaboration'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ],
            params: {
                collaborationId: { type: "string"}
            },
        },
        handler: async function (request, reply) {
            const result = await FormCollaborationResolver.getInstance().getValues(request.params.collaborationId, request.User);
            reply.status(200).send(result);
        }
    });

    fastify.route<{Params: { collaborationId: string; }}>({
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
                collaborationId: { type: "string"}
            },
        },
        handler: async function (request, reply) {
            const result = await FormCollaborationResolver.getInstance().setValue(request.params.collaborationId, request.body as IValues, request.User);
            reply.status(200).send(result);
        }
    });
    
}