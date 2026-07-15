import type { FastifyInstance } from "fastify";
import { pluginCors } from "./cors.js";
import { pluginJwt } from "./jwt.js";
import { pluginSwagger } from "./swagger.js";
import { pluginStatic } from "./static.js";
import { pluginCookie } from "./cookie.js";
import { pluginApiKey } from "./apiKey.js";
import { pluginAuth } from "./auth.js";
import { pluginServiceProxy } from "./serviceProxy.js";
import { pluginDevUiProxy } from "./devUiProxy.js";
import { pluginTenant } from "./tenant.js";
import { pluginMultipart } from "./multipart.js";

export async function registerPlugins(fastify: FastifyInstance) {
    pluginCors(fastify);
    pluginCookie(fastify);
    pluginJwt(fastify);
    pluginApiKey(fastify);
    pluginAuth(fastify);
    pluginServiceProxy(fastify);
    pluginTenant(fastify);
    pluginMultipart(fastify);
    await pluginSwagger(fastify);
    pluginStatic(fastify);
    await pluginDevUiProxy(fastify);
}