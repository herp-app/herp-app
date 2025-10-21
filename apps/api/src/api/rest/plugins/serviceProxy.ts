import type { FastifyInstance } from "fastify";
import * as Configs from '../../../serverconfig/index.js';
import User from "../../../system/user/User.js";
import MicroserviceService from "../../../system/microservices/MicroserviceService.js";
import FastifyProxy from '@fastify/http-proxy';

// using declaration merging, add your plugin props to the appropriate fastify interfaces
declare module 'fastify' {
    interface FastifyRequest {
      User: User;
    }
  }

export function pluginServiceProxy(fastify: FastifyInstance) {

    const microservices = MicroserviceService.getInstance().getMicroservices();

    for (const service of microservices.data) {
      const path = `/services/${service.name.replace(/\./g, "-")}`;


      console.log("Service available under ", service.name, path);

      fastify.register(FastifyProxy, {
          upstream: `http://${service.host}:${service.port}${path}`,
          prefix: path, // optional
          http2: false, // optional
          replyOptions: {
            rewriteRequestHeaders: (req, headers) => ({
              ...headers,
              'x-forwarded-host': req.headers.host ?? '',
              'x-forwarded-proto': req.protocol ?? 'http',
              'x-forwarded-prefix': '/services/inquiry-herp-app', // optional, hilfreich für Logs
              host: req.headers.host ?? headers.host,             // Host durchreichen
            }),
          },
      });

    }

}