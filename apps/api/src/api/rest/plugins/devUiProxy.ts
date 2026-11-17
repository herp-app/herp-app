import type { FastifyInstance } from "fastify";
import FastifyProxy from "@fastify/http-proxy";
import { getServerConfigs } from "../../../serverconfig/index.js";

export async function pluginDevUiProxy(fastify: FastifyInstance) {
    // Only enabled when the server is explicitly configured for dev.
    if (!getServerConfigs().dev) { return; }

    const viteUpstream = process.env.VITE_DEV_UPSTREAM ?? "http://127.0.0.1:3000";
    fastify.log.info({ viteUpstream }, "Dev UI proxy enabled");

    fastify.register(FastifyProxy, {
        upstream: viteUpstream,
        prefix: "/__hmr",
        websocket: true,
    });

    fastify.register(FastifyProxy, {
        upstream: viteUpstream,
        prefix: "",
        websocket: false,

        httpMethods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],

        replyOptions: {
            rewriteRequestHeaders: (_req, headers) => {
                const h: Record<string, any> = { ...headers };
                delete h["content-length"];
                delete h["Content-Length"];
                h["accept-encoding"] = "identity";
                h["host"] = new URL(viteUpstream).host;
                return h;
            },
            onError: (reply, error) => {
                fastify.log.error({ err: error }, "Proxy to Vite failed");
                reply.code(502).send({ error: "vite_upstream_proxy_failed" });
            },
        },
    });
}
