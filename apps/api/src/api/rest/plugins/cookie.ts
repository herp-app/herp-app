import type { FastifyInstance } from "fastify";
import FastifyCookie from "@fastify/cookie";
import * as Configs from '../../../serverconfig/index.js';


export function pluginCookie(fastify: FastifyInstance) {

    fastify.register(FastifyCookie, {
        secret: Configs.getServerConfigs().jwtSecret,
        hook: 'onRequest',
        parseOptions: {}, 
      });
}