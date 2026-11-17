import type { FastifyInstance } from "fastify";

export function routeCollaboration(fastify: FastifyInstance) {

    fastify.route<{Params: { roomId: string; }}>({
        method: 'GET',
        url: '/api/collaboration/:roomId/values',
        schema: {
            description: 'Get a collaboration by id',
            tags: ['collaboration'],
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
            // const room = CollaborationResolver.getInstance().getRoomById(request.params.roomId);
            
            // console.log("=====", room.getMap("data").get("count"));
            // reply.status(200).send(room.getMap("data").toJSON());
        }
    });

    fastify.route<{Params: { roomId: string; }}>({
        method: 'POST',
        url: '/api/collaboration/:roomId/values',
        schema: {
            description: 'Get a collaboration by id',
            tags: ['collaboration'],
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
            // const room = CollaborationResolver.getInstance().getRoomById(request.params.roomId);
            // const data = room.getMap("data");
            // const count = data.get("count") as number;
            // data.set("count", count + 1);
            // reply.status(200).send(data.toJSON());
        }
    });
    
}