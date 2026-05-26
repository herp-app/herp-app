import type { FastifyInstance } from "fastify";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";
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
            const logEntry = SystemLogMessageService.getInstance().log({
                message: body.message,
                variant: body.variant,
                source: body.source ?? "client",
                category: body.category,
                details: body.details,
                readableOnUi: false,
            });
            reply.send(logEntry);
        },
    });

    // Read logs (admin endpoint)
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
            const logs = SystemLogMessageService.getInstance().readLogs(
                request.query.source,
                request.query.lines ?? 200,
            );
            reply.send(logs);
        },
    });
}
