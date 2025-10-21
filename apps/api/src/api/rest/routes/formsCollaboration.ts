import type { FastifyInstance } from "fastify";
import type { IValues } from "../../../system/fields/BaseCollection.js";
import FormCollaborationService from "../../../system/formsCollaboration/FormCollaborationService.js";

export function routeFormsCollaboration(fastify: FastifyInstance) {


    // Get all Formcollaborations
    // fastify.route<{Params: { collaborationId: string; }}>({
    //     method: 'GET',
    //     url: '/api/formsCollaboration',
    //     schema: {
    //         description: 'Get all active collaborations',
    //         tags: ['formsCollaboration'],
    //         response: 200,
    //         security: [
    //             {
    //               "Authorization": []
    //             }
    //           ],
    //     },
    //     handler: async function (request, reply) {
    //         const result = await FormCollaborationResolver.getInstance().getCollaborations(request.User);
    //         reply.status(200).send(result.map(entry => entry));
    //     }
    // });

        // Get current Values
        // fastify.route<{Params: { collaborationId: string; formId: string; }}>({
        //     method: 'GET',
        //     url: '/api/formsCollaboration/:collaborationId/:formId',
        //     schema: {
        //         description: 'Get current values of a collaboration form',
        //         tags: ['formsCollaboration'],
        //         response: 200,
        //         security: [
        //             {
        //               "Authorization": []
        //             }
        //           ],
        //         params: {
        //             collaborationId: { type: "string"}
        //         },
        //     },
        //     handler: async function (request, reply) {
        //         const result = await FormCollaborationResolver.getInstance().getFormCollaboration({collaborationId: request.params.collaborationId, formId: request.params.formId, user: request.User});
        //         reply.status(200).send(result);
        //     }
        // });


    // Get current Values
    // fastify.route<{Params: { collaborationId: string; formId: string; }}>({
    //     method: 'GET',
    //     url: '/api/formsCollaboration/:collaborationId/:formId/values',
    //     schema: {
    //         description: 'Get current values of a collaboration form',
    //         tags: ['formsCollaboration'],
    //         response: 200,
    //         security: [
    //                 {
    //                 "Authorization": []
    //                 }
    //             ],
    //         params: {
    //             collaborationId: { type: "string"}
    //         },
    //     },
    //     handler: async function (request, reply) {
    //         const result = await FormCollaborationResolver.getInstance().getValues(request.params.collaborationId, request.params.formId, request.User);
    //         reply.status(200).send(result);
    //     }
    // });

    fastify.route<{Params: { collaborationId: string; formId: string; }}>({
        method: 'PUT',
        url: '/api/formsCollaboration/:collaborationId/:formId/values',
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
            const collaboration = FormCollaborationService.getInstance().getCollaboration(request.params.collaborationId);
            const userDoc = await collaboration.join(request.User);
            userDoc.setValues(request.body as IValues);


            // const result = await FormCollaborationResolver.getInstance().setValue(request.params.collaborationId, request.params.formId, request.body as IValues, request.User);
            reply.status(200).send({ok: true});
        }
    });
    
}