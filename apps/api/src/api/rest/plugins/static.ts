import type { FastifyInstance } from "fastify";
import FastifyStatic from "@fastify/static";
import Path from "path";
import { fileURLToPath } from "node:url";
import { getServerConfigs } from "../../../serverconfig/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = Path.dirname(__filename);



export function pluginStatic(fastify: FastifyInstance) {

    // Skip static UI serving when the server is configured to proxy to Vite.
    if (getServerConfigs().dev) { return; }

    fastify.register((childContext, _, done) => {
        childContext.register(FastifyStatic, {
            root: Path.join(__dirname, "..", "..", "..", 'ui'),
            wildcard: false,
            // Hashed assets never change under their name; the unhashed shared entries under
            // /herp-shared/ (what app widgets import) change with every UI build, so a browser
            // must revalidate them — the ETag keeps that cheap.
            setHeaders: (res, filePath) => {
                if (/[\\/]assets[\\/][^\\/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/.test(filePath)) {
                    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
                } else if (/[\\/]herp-shared[\\/]/.test(filePath)) {
                    res.setHeader("Cache-Control", "no-cache");
                }
            },
        });
        childContext.setNotFoundHandler((_, reply) => {
            return reply.code(200).type('text/html').sendFile('index.html');
        });
        // Asset route must live inside the same scope as @fastify/static — that's where
        // `reply.sendFile` is decorated. Outside the scope it would throw.
        childContext.route<{Params: { asset: string; }}>({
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
        done();
    });
}