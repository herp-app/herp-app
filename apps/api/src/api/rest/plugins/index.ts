import { FastifyInstance } from "fastify";
import { pluginCors } from "./cors";
import { pluginJwt } from "./jwt";
import { pluginSwagger } from "./swagger";

export async function registerPlugins(fastify: FastifyInstance) {
    pluginCors(fastify);
    pluginJwt(fastify);
    await pluginSwagger(fastify);
}