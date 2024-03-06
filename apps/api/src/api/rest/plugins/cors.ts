import { FastifyInstance } from "fastify";
import * as Configs from '../../../serverconfig';
import FastifyCors from "@fastify/cors";


export function pluginCors(fastify: FastifyInstance) {

    const corsConfig = Configs.getServerConfigs().cors;

    fastify.register(FastifyCors, {
        // This is NOT recommended for production as it enables reflection exploits
        origin: corsConfig !== undefined ? corsConfig : true,
        credentials: true,
    });
}