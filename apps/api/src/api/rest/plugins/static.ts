import type { FastifyInstance } from "fastify";
import FastifyStatic from "@fastify/static";
import Path from "path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = Path.dirname(__filename);



export function pluginStatic(fastify: FastifyInstance) {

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
}