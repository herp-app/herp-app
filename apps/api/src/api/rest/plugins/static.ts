import { FastifyInstance } from "fastify";
import FastifyStatic from "@fastify/static";
import * as Path from "path";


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