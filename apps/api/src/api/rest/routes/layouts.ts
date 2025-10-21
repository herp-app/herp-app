import type { FastifyInstance } from "fastify";
import type { ILayout } from "../../../system/layout/Layout.js";
import LayoutResolver from "../../../resolvers/LayoutResolver.js";

export function routeLayouts(fastify: FastifyInstance) {


    // Layout
    fastify.route({
        method: 'GET',
        url: '/api/layouts',
        schema: {
            description: 'Get all layouts',
            tags: ['layouts'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const layouts = await LayoutResolver.getInstance().getLayouts({user: request.User});
            reply.status(200).send(layouts.data);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/layouts/:id',
        schema: {
            description: 'Get an layout by id',
            tags: ['layouts'],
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
            const layout = await LayoutResolver.getInstance().getLayoutById(request.params.id, request.User);
            reply.status(200).send(layout);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/layouts',
        schema: {
            description: 'Create an layout',
            tags: ['layouts'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const layout = await LayoutResolver.getInstance().createLayout({...request.body as ILayout, type: "layout", _hid: undefined}, request.User);
            reply.status(200).send(layout);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/layouts/:id',
        schema: {
            description: 'Update an layout',
            tags: ['layouts'],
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
                const layout = await LayoutResolver.getInstance().updateLayout(request.params.id, request.body as Partial<ILayout>, request.User);
                reply.status(200).send(layout);
            }
        }
    });

    // LayoutEmbedded

    fastify.route({
        method: 'GET',
        url: '/api/layouts/embedded',
        schema: {
            description: 'Get all layout embedded',
            tags: ['layouts'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const embedded = await LayoutResolver.getInstance().getLayoutEmbedded({user: request.User});
            reply.status(200).send(embedded.data);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/layouts/embedded/:id',
        schema: {
            description: 'Get an layout embedded by id',
            tags: ['layouts'],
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
            const embedded = await LayoutResolver.getInstance().getLayoutEmbeddedById(request.params.id, request.User);
            reply.status(200).send(embedded);
        }
    });

    fastify.route({
        method: 'GET',
        url: '/api/layouts/schema',
        schema: {
            tags: ['layouts'],
            description: 'Get layouts schema',
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const layoutSchema = await LayoutResolver.getInstance().getLayoutSchema(request.User);
            reply.status(200).send(layoutSchema);
        }
    });

    
}