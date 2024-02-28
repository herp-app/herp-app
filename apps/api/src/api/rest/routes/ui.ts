import { FastifyInstance } from "fastify";
import * as Path from "path";


export function routeUi(fastify: FastifyInstance) {


    // UI
    fastify.route<{Params: { asset: string; }}>({
        method: 'GET',
        url: '/:asset',
        schema: {
            description: 'Serves the ui of herp',
            tags: ['ui'],
            response: 200,
        },
        handler: async function (request, reply) {
            return reply.sendFile(request.params.asset);
        }
    });
    
}