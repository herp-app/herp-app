import type { FastifyInstance } from "fastify";
import SystemLogMessageResolver from "../../../resolvers/SystemLogMessageResolver.js";
import type { SystemLogVariant, SystemLogErrorCategory } from "../../../system/systemLogMessages/SystemLogMessageError.js";

type SystemLogSource = "server" | "client";

interface SystemLogMessageClientBody {
    message: string;
    category?: SystemLogErrorCategory;
    variant: SystemLogVariant;
    details?: string;
    source: SystemLogSource;
    timestamp: string;
}

export function routeSystemLogMessages(fastify: FastifyInstance) {
    // Receive logs from frontend clients
    fastify.route<{Body: SystemLogMessageClientBody}>({
        method: 'POST',
        url: '/api/system-log-messages',
        schema: {
            description: 'Receive a log message from a client',
            tags: ['system-log-messages'],
            body: {
                type: 'object',
                properties: {
                    message: { type: 'string' },
                    category: { type: 'string' },
                    variant: { type: 'string', enum: ['error', 'warning', 'info', 'log'] },
                    details: { type: 'string' },
                    source: { type: 'string', enum: ['server', 'client'] },
                    timestamp: { type: 'string' },
                },
                required: ['message', 'variant', 'source', 'timestamp'],
            },
        },
        handler: async function (request, reply) {
            const body = request.body;
            reply.send(SystemLogMessageResolver.getInstance().logClientEntry({
                message: body.message,
                variant: body.variant,
                source: body.source,
                category: body.category,
                details: body.details,
            }));
        },
    });

    // Read logs (admin endpoint): `System` read, like the live log socket; answers { data, length }
    fastify.route<{Querystring: {source?: SystemLogSource, lines?: number}}>({
        method: 'GET',
        url: '/api/system-log-messages',
        schema: {
            description: 'Read log messages from the server',
            tags: ['system-log-messages'],
            querystring: {
                type: 'object',
                properties: {
                    source: { type: 'string', enum: ['server', 'client'] },
                    lines: { type: 'number' },
                },
            },
        },
        handler: async function (request, reply) {
            reply.send(await SystemLogMessageResolver.getInstance().readLogs(
                request.User,
                request.query.source,
                request.query.lines ?? 200,
            ));
        },
    });
}
