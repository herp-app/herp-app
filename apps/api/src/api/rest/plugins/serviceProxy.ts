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
      const safeName = service.name.replace(/\./g, "-");

      // Public paths (all go through herp API / same origin)
      const uiPath = `/services/${safeName}/ui`;
      const apiPath = `/services/${safeName}/api`;

      console.log("Service available under", service.name, "UI:", uiPath, "API:", apiPath);


      // UI proxy: maps /services/<service>/ui/*  ->  http://<service>:<port>/*
      fastify.register(FastifyProxy, {
        upstream: `http://${service.host}:${service.port}`,
        prefix: uiPath,
        rewritePrefix: "/",
        websocket: true,
        http2: false,
        replyOptions: {
          rewriteRequestHeaders: (req, headers) => ({
            ...headers,
            "x-forwarded-host": req.headers.host ?? "",
            "x-forwarded-proto": req.protocol ?? "http",
            "x-forwarded-prefix": uiPath,
            host: req.headers.host ?? headers.host,
          }),
        },
      });

      // API proxy: maps /services/<service>/api/*  ->  http://<service>:<port>/api/*
      fastify.register(FastifyProxy, {
        upstream: `http://${service.host}:${service.port}`,
        prefix: apiPath,
        rewritePrefix: "/api",
        http2: false,
        replyOptions: {
          rewriteRequestHeaders: (req, headers) => ({
            ...headers,
            "x-forwarded-host": req.headers.host ?? "",
            "x-forwarded-proto": req.protocol ?? "http",
            "x-forwarded-prefix": apiPath,
            host: req.headers.host ?? headers.host,
          }),
        },
      });

    }

}