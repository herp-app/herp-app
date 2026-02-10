import type { FastifyInstance } from "fastify";
import FastifyStatic from "@fastify/static";
import Path from "path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = Path.dirname(__filename);



export function pluginStatic(fastify: FastifyInstance) {

    // active outside of dev
    const isDev = (process.env.NODE_ENV || "dev") === "dev";
    if (isDev) return;

    fastify.register((childContext, _, done) => {
        childContext.register(FastifyStatic, {
            root: Path.join(__dirname, "..", "..", "..", 'ui'),
            wildcard: false
        });
        childContext.setNotFoundHandler((_, reply) => {
            return reply.code(200).type('text/html').sendFile('index.html');
        });
        done();
    });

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