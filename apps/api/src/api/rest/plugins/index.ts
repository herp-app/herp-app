import { FastifyInstance } from "fastify";
import { pluginCors } from "./cors";
import { pluginJwt } from "./jwt";
import { pluginSwagger } from "./swagger";
import { pluginStatic } from "./static";
import { pluginCookie } from "./cookie";
import { pluginApiKey } from "./apiKey";
import { pluginAuth } from "./auth";
import { pluginServiceProxy } from "./serviceProxy";

export async function registerPlugins(fastify: FastifyInstance) {
    pluginCors(fastify);
    pluginCookie(fastify);
    pluginStatic(fastify);
    pluginJwt(fastify);
    pluginApiKey(fastify);
    pluginAuth(fastify);
    pluginServiceProxy(fastify);
    await pluginSwagger(fastify);
}