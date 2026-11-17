import type { FastifyInstance } from "fastify";
import FastifySwagger from "@fastify/swagger";
import FastifySwaggerUi from "@fastify/swagger-ui";

export async function pluginSwagger(fastify: FastifyInstance) {
    
    await fastify.register(FastifySwagger, {
        swagger: {
            info: {
                title: 'hERP API',
                description: 'The documentation of the herps rest api.',
                version: '1.0.0'
            },
            externalDocs: {
                url: 'https://herp.app',
                description: 'Find more info here'
            },
            host: 'localhost:5050',
            schemes: ['http'],
            consumes: ['application/json'],
            produces: ['application/json'],
            tags: [
                { name: "bundles", description: "Groups configuration together."},
                { name: "fields", description: "Handles configuration of all kind of Fields." },
                { name: "entities", description: "Represents the configured structure of data." },
                { name: "content", description: "Delivers the content of the entities structure." },
                { name: "layouts", description: "Configurations for layouts used by the ui to create grids and other ui elements." },
                { name: "forms", description: "Configurations for forms used by the ui to create styled forms." },
                { name: "formsCollaboration", description: "Endpoints to interact with a form collaboration via rest endpoints" },
                { name: "views", description: "Configurations for views used by the ui to create content listings." },
                { name: "menus", description: "Configurations for menus used by the ui to provide a navigation." },
                { name: "users", description: "System endpoints for user authentication." },
                { name: "translations", description: "Getting translated strings for the ui." },
                { name: "permissions", description: "Handles permissions for the system." },
                { name: "install", description: "Allow installation of herp" },
                { name: "apps", description: "Register, install or uninstall apps" },
                { name: "workflows", description: "Handle workflows of the system." },
            ],
            definitions: {
                User: {
                    type: 'object',
                    required: ['id', 'email'],
                    properties: {
                        id: { type: 'string', format: 'uuid' },
                        firstName: { type: 'string' },
                        lastName: { type: 'string' },
                        email: {type: 'string', format: 'email' }
                    }
                }
            },
            securityDefinitions: {
                Authorization: {
                    type: 'apiKey',
                    name: 'Authorization',
                    in: 'header'
                }
            }
        },
    });

    fastify.register(FastifySwaggerUi, {
        routePrefix: '/documentation',
        uiConfig: {
            docExpansion: 'full',
            deepLinking: false
        },
        uiHooks: {
            onRequest: function (request, reply, next) { next(); },
            preHandler: function (request, reply, next) { next(); }
        },
        staticCSP: true,
        transformStaticCSP: (header) => header,
        transformSpecification: (swaggerObject, request, reply) => { return swaggerObject; },
        transformSpecificationClone: true
    });
}