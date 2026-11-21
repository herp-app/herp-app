import type { FastifyInstance } from "fastify";
import PermissionResolver from "../../../resolvers/PermissionResolver.js";

export function routePermissions(fastify: FastifyInstance) {

    fastify.route({
        method: 'GET',
        url: '/api/permissions',
        schema: {
            description: 'Get all permissions registered by the system',
            tags: ['permissions'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
        },
        handler: async function (request, reply) {
            const permissions = await PermissionResolver.getInstance().getRegisteredPermissions(request.User);
            reply.status(200).send({
                data: permissions.data,
                length: permissions.length,
            });
        }
    });

}
