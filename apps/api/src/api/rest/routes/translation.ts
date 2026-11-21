import type { FastifyInstance } from "fastify";
import TranslationResolver from "../../../resolvers/TranslationResolver.js";

export function routeTranslations(fastify: FastifyInstance) {


    // Login
    fastify.route({
        method: 'GET',
        url: '/api/translations',
        schema: {
            description: 'Get a list of available contries with translations',
            tags: ['translations'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            const languages = TranslationResolver.getInstance().getLanguages();
            reply.status(200).send(languages);
        }
    });


    fastify.route<{Params: { language: string; }}>({
        method: 'GET',
        url: '/api/translations/:language',
        schema: {
            description: 'Get all translations of a language',
            tags: ['translations'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    language: { type: "string"}
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const translation = TranslationResolver.getInstance().getTranslations(request.params.language);
            reply.status(200).send(translation.values);
        }
    });
 
 
    fastify.route<{Params: { language: string; }, Body: {stringId: string}}>({
        method: 'POST',
        url: '/api/translations/:language',
        schema: {
            description: 'Translate a specific text id',
            tags: ['translations'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    language: { type: "string"},
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const translation = TranslationResolver.getInstance().translate(request.params.language, request.body.stringId);
            reply.status(200).send(translation);
        }
    });


    
}