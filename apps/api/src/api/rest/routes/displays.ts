import type { FastifyInstance } from "fastify";
import type { IDisplay } from "../../../system/displays/Display.js";
import DisplayResolver from "../../../resolvers/DisplayResolver.js";

export function routeDisplays(fastify: FastifyInstance) {


    // Login
    fastify.route({
        method: 'GET',
        url: '/api/displays',
        schema: {
            description: 'Get all displays',
            tags: ['displays'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const displays = await DisplayResolver.getInstance().getDisplays({user: request.User});
            reply.status(200).send(displays.data);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/displays/:id',
        schema: {
            description: 'Get an display by id',
            tags: ['displays'],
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
            const display = await DisplayResolver.getInstance().getDisplayById(request.params.id, request.User);
            reply.status(200).send(display);
        }
    });

    fastify.route({
        method: 'POST',
        url: '/api/displays',
        schema: {
            description: 'Create an display',
            tags: ['displays'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const display = await DisplayResolver.getInstance().createDisplay({...request.body as IDisplay, type: "display"}, request.User, 'rest-api');
            reply.status(200).send(display);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'PUT',
        url: '/api/displays/:id',
        schema: {
            description: 'Update an display',
            tags: ['displays'],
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
                const display = await DisplayResolver.getInstance().updateDisplay(request.params.id, request.body as Partial<IDisplay>, request.User, 'rest-api');
                reply.status(200).send(display);
            }
        }
    });

    
}