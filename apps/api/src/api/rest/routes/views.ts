import type { FastifyInstance } from "fastify";
import type { IView } from "../../../system/views/View.js";
import ViewResolver from "../../../resolvers/ViewResolver.js";
import HerpId from "../../../system/utils/idProvider/IdProvider.js";

export function routeViews(fastify: FastifyInstance) {


    // Login
    fastify.route({
        method: 'GET',
        url: '/api/views',
        schema: {
            description: 'Get all views',
            tags: ['views'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const views = await ViewResolver.getInstance().getViews({user: request.User});
            reply.status(200).send(views);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/views/:id',
        schema: {
            description: 'Get an view by id',
            tags: ['views'],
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
            const view = await ViewResolver.getInstance().getViewById(request.params.id, request.User);
            reply.status(200).send(view);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/views',
        schema: {
            description: 'Create a view',
            tags: ['views'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const view = await ViewResolver.getInstance().createView({...request.body as IView, type: "view"}, request.User, 'rest-api');
            reply.status(200).send(view);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/views/:id',
        schema: {
            description: 'Update a view',
            tags: ['views'],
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
                const view = await ViewResolver.getInstance().updateView(request.params.id, request.body as Partial<IView>, request.User, 'rest-api');
                reply.status(200).send(view);
            }
        }
    });


    fastify.route<{
        Params: { id: string; }, 
        Body: {_hid: string, toIndex: number, toColumn: string}
    }>({
        method: 'PUT',
        url: '/api/views/:id/kanban/card',
        schema: {
            description: 'Update a position of a card in a kanban view',
            tags: ['views'],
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
            body: {
                type: 'object',
                properties: {
                    _hid: {type: "string"},
                    toIndex: {type: "number"},
                    toColumn: {type: "string"},
                    place: {type: "string"},
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            if (request.params.id) {
                const response = await ViewResolver.getInstance().updateViewKanbanCard(request.params.id, {...request.body, _hid: new HerpId(request.body._hid)}, request.User);
                reply.status(200).send(response);
            }
        }
    });

    
}