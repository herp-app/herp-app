import type { FastifyInstance } from "fastify";
import type { IPersona } from "../../../system/personas/Persona.js";
import PersonaResolver from "../../../resolvers/PersonaResolver.js";

export function routePersonas(fastify: FastifyInstance) {


    // Login
    fastify.route({
        method: 'GET',
        url: '/api/personas',
        schema: {
            description: 'Get all personas',
            tags: ['personas'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const personas = await PersonaResolver.getInstance().getPersonas({user: request.User});
            reply.status(200).send(personas.data);
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/personas/:id',
        schema: {
            description: 'Get an persona by id',
            tags: ['personas'],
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
            const persona = await PersonaResolver.getInstance().getPersonaById(request.params.id, request.User);
            reply.status(200).send(persona);
        }
    });

    fastify.route<{Body: IPersona}>({
        method: 'POST',
        url: '/api/personas',
        schema: {
            description: 'Create an persona',
            tags: ['personas'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const persona = await PersonaResolver.getInstance().createPersona({...request.body, type: "persona"}, request.User);
            reply.status(200).send(persona);
        }
    });


    fastify.route<{Params: { id: string; }, Body: Partial<IPersona>}>({
        method: 'PUT',
        url: '/api/personas/:id',
        schema: {
            description: 'Update an persona',
            tags: ['personas'],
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
                const persona = await PersonaResolver.getInstance().updatePersona(request.params.id, request.body, request.User);
                reply.status(200).send(persona);
            }
        }
    });


    fastify.route<{Params: { id: string; }}>({
        method: 'DELETE',
        url: '/api/personas/:id',
        schema: {
            description: 'Delete a persona',
            tags: ['personas'],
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
            await PersonaResolver.getInstance().deletePersona(request.params.id, request.User);
            reply.status(200).send({success: true});
        }
    });


    fastify.route({
        method: 'GET',
        url: '/api/personas/schema',
        schema: {
            description: 'Get persona schema',
            tags: ['personas'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
        },
        handler: async function (request, reply) {
            const personaSchema = await PersonaResolver.getInstance().getPersonaSchema(request.User);
            reply.status(200).send(personaSchema);
        }
    });


}