import type { FastifyInstance } from 'fastify';
import VocabularyResolver from '../../../resolvers/VocabularyResolver.js';

/**
 * @file REST routes of vocabularies: list and create them for the manager, read the terms of one,
 * add a term while entering data and relabel, colour or retire a term. Permissions live in the
 * VocabularyResolver.
 */

export function routeVocabularies(fastify: FastifyInstance) {

    fastify.route({
        method: 'GET',
        url: '/api/vocabularies',
        schema: {
            description: 'All vocabularies with their terms, for the manager',
            tags: ['vocabularies'],
            response: 200,
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const vocabularies = await VocabularyResolver.getInstance().getVocabularies(request.User);
            reply.status(200).send(vocabularies);
        },
    });

    fastify.route<{ Body: { name: string, label?: string } }>({
        method: 'POST',
        url: '/api/vocabularies',
        schema: {
            description: 'Create an empty vocabulary',
            tags: ['vocabularies'],
            response: 200,
            security: [{ "Authorization": [] }],
            body: {
                type: 'object',
                properties: {
                    // No dot: a dotted name would be indistinguishable from a
                    // hid and could never be resolved again (see the resolver).
                    name: { type: "string", pattern: "^[^.]+$" },
                    label: { type: "string" },
                },
                required: ["name"],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const created = await VocabularyResolver.getInstance().createVocabulary({
                user: request.User,
                name: request.body.name,
                label: request.body.label,
            });
            reply.status(200).send(created);
        },
    });

    // The parameterised route comes last so "/api/vocabularies" never resolves
    // as a vocabulary called nothing.
    fastify.route<{ Params: { vocabulary: string } }>({
        method: 'GET',
        url: '/api/vocabularies/:vocabulary',
        schema: {
            description: 'Terms of one vocabulary, addressed by hid or by name, plus what the acting user may do with it',
            tags: ['vocabularies'],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: 'object',
                properties: { vocabulary: { type: "string" } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const resolver = VocabularyResolver.getInstance();
            const [terms, abilities] = await Promise.all([
                resolver.getTerms({ user: request.User, vocabulary: request.params.vocabulary }),
                resolver.getAbilities(request.User),
            ]);
            reply.status(200).send({ ...terms, abilities });
        },
    });

    fastify.route<{ Params: { vocabulary: string }, Body: { label: string } }>({
        method: 'POST',
        url: '/api/vocabularies/:vocabulary/terms',
        schema: {
            description: 'Add a term to a vocabulary and return its stable key',
            tags: ['vocabularies'],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: 'object',
                properties: { vocabulary: { type: "string" } },
                additionalProperties: false,
            },
            body: {
                type: 'object',
                properties: { label: { type: "string" } },
                required: ["label"],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const term = await VocabularyResolver.getInstance().addTerm({
                user: request.User,
                vocabulary: request.params.vocabulary,
                label: request.body.label,
            });
            reply.status(200).send(term);
        },
    });

    fastify.route<{ Params: { vocabulary: string, key: string }, Body: { label?: string, active?: boolean, color?: string | null } }>({
        method: 'PATCH',
        url: '/api/vocabularies/:vocabulary/terms/:key',
        schema: {
            description: 'Relabel, colour or (de)activate a term; the key itself never changes. A null or empty color removes the colour',
            tags: ['vocabularies'],
            response: 200,
            security: [{ "Authorization": [] }],
            params: {
                type: 'object',
                properties: {
                    vocabulary: { type: "string" },
                    key: { type: "string" },
                },
                additionalProperties: false,
            },
            body: {
                type: 'object',
                properties: {
                    label: { type: "string" },
                    active: { type: "boolean" },
                    // Checked by the resolver: #rrggbb, a theme role or a MUI colour name.
                    color: { type: ["string", "null"] },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const term = await VocabularyResolver.getInstance().updateTerm({
                user: request.User,
                vocabulary: request.params.vocabulary,
                key: request.params.key,
                label: request.body.label,
                active: request.body.active,
                color: request.body.color,
            });
            reply.status(200).send(term);
        },
    });
}
