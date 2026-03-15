import type { FastifyInstance } from "fastify";
import type { ILayout2 } from "../../../system/layout2/Layout2.js";
import Layout2Resolver from "../../../resolvers/Layout2Resolver.js";

export function routeLayouts2(fastify: FastifyInstance) {

    fastify.route({
        method: 'GET',
        url: '/api/layouts2',
        schema: {
            description: 'Get all layout2',
            tags: ['layouts2'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const layouts = await Layout2Resolver.getInstance().getLayouts({user: request.User});
            reply.status(200).send(layouts.data);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/layouts2/:id',
        schema: {
            description: 'Get a layout2 by id',
            tags: ['layouts2'],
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
            const layout = await Layout2Resolver.getInstance().getLayoutById(request.params.id, request.User);
            reply.status(200).send(layout);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/layouts2',
        schema: {
            description: 'Create a layout2',
            tags: ['layouts2'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const layout = await Layout2Resolver.getInstance().createLayout({...request.body as ILayout2, type: "layout2", _hid: undefined}, request.User);
            reply.status(200).send(layout);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/layouts2/:id',
        schema: {
            description: 'Update a layout2',
            tags: ['layouts2'],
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
                const layout = await Layout2Resolver.getInstance().updateLayout(request.params.id, request.body as Partial<ILayout2>, request.User);
                reply.status(200).send(layout);
            }
        }
    });

    fastify.route({
        method: 'GET',
        url: '/api/layouts2/schema',
        schema: {
            tags: ['layouts2'],
            description: 'Get layout2 schema',
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const layoutSchema = await Layout2Resolver.getInstance().getLayoutSchema(request.User);
            reply.status(200).send(layoutSchema);
        }
    });

}
