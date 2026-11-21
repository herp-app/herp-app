import type { FastifyInstance } from "fastify";
import type { ILayout } from "../../../system/layout/Layout.js";
import LayoutResolver from "../../../resolvers/LayoutResolver.js";

export function routeLayouts(fastify: FastifyInstance) {

    fastify.route({
        method: 'GET',
        url: '/api/layouts',
        schema: {
            description: 'Get all layout',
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
            description: 'Get a layout by id',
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
            description: 'Create a layout',
            tags: ['layouts'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const layout = await LayoutResolver.getInstance().createLayout({...request.body as ILayout, type: "layout", _hid: undefined}, request.User, 'rest-api');
            reply.status(200).send(layout);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/layouts/:id',
        schema: {
            description: 'Update a layout',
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
                const layout = await LayoutResolver.getInstance().updateLayout(request.params.id, request.body as Partial<ILayout>, request.User, 'rest-api');
                reply.status(200).send(layout);
            }
        }
    });

    fastify.route({
        method: 'GET',
        url: '/api/layouts/embedded',
        schema: {
            description: 'Get all embedded layouts',
            tags: ['layouts'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const embedded = await LayoutResolver.getInstance().getLayoutEmbedded({ user: request.User });
            reply.status(200).send(embedded.data);
        }
    });

    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/layouts/embedded/:id',
        schema: {
            description: 'Get an embedded layout by id',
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
            reply.status(200).send(embedded ?? null);
        }
    });

    fastify.route({
        method: 'GET',
        url: '/api/layouts/schema',
        schema: {
            tags: ['layouts'],
            description: 'Get layout schema',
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

    fastify.route({
        method: 'GET',
        url: '/api/layouts/element-schemas',
        schema: {
            tags: ['layouts'],
            description: 'Get per-element-type settings schemas for the layout designer',
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const elementSchemas = await LayoutResolver.getInstance().getElementSchemas();
            reply.status(200).send(elementSchemas);
        }
    });

}
