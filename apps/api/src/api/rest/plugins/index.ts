import { FastifyInstance } from "fastify";
import { pluginCors } from "./cors";
import { pluginJwt } from "./jwt";
import { pluginSwagger } from "./swagger";
import { pluginStatic } from "./static";

export async function registerPlugins(fastify: FastifyInstance) {
    pluginCors(fastify);
    pluginStatic(fastify);
    pluginJwt(fastify);
    await pluginSwagger(fastify);
}