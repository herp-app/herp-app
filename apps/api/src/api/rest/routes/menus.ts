import type { FastifyInstance } from "fastify";
import type { IMenu } from "../../../system/menu/Menu.js";
import MenuResolver from "../../../resolvers/MenuResolver.js";

export function routeMenus(fastify: FastifyInstance) {


    // Login
    fastify.route({
        method: 'GET',
        url: '/api/menus',
        schema: {
            description: 'Get all menus',
            tags: ['menus'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const menus = await MenuResolver.getInstance().getMenus({user: request.User});
            reply.status(200).send(menus.data);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/menus/:id',
        schema: {
            description: 'Get an menu by id',
            tags: ['menus'],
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
            const menu = await MenuResolver.getInstance().getMenuById(request.params.id, request.User);
            reply.status(200).send(menu);
        }
    });

    fastify.route<{Body: IMenu}>({
        method: 'POST',
        url: '/api/menus',
        schema: {
            description: 'Create an menu',
            tags: ['menus'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const menu = await MenuResolver.getInstance().createMenu({...request.body, type: "menu"}, request.User);
            reply.status(200).send(menu);
        }
    });


    fastify.route<{Params: { id: string; }, Body: Partial<IMenu>}>({
        method: 'PUT',
        url: '/api/menus/:id',
        schema: {
            description: 'Update an menu',
            tags: ['menus'],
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
                const menu = await MenuResolver.getInstance().updateMenu(request.params.id, request.body, request.User);
                reply.status(200).send(menu);
            }
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'DELETE',
        url: '/api/menus/:id',
        schema: {
            description: 'Delete a menu',
            tags: ['menus'],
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
            await MenuResolver.getInstance().deleteMenu(request.params.id, request.User);
            reply.status(200).send({success: true});
        }
    });


    fastify.route({
        method: 'GET',
        url: '/api/menus/schema',
        schema: {
            description: 'Get menu schema',
            tags: ['menus'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
        },
        handler: async function (request, reply) {
            const menuSchema = await MenuResolver.getInstance().getMenuSchema(request.User);
            reply.status(200).send(menuSchema);
        }
    });


}