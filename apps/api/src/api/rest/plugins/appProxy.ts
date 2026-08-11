import type { FastifyInstance } from "fastify";
import * as Configs from '../../../serverconfig/index.js';
import User from "../../../system/user/User.js";
import AppService from "../../../system/apps/AppService.js";
import FastifyProxy from '@fastify/http-proxy';

// using declaration merging, add your plugin props to the appropriate fastify interfaces
declare module 'fastify' {
    interface FastifyRequest {
      User: User;
    }
  }

export function pluginServiceProxy(fastify: FastifyInstance) {

    const apps = AppService.getInstance().getApps();

    for (const app of apps.data) {
      const safeName = app.name.replace(/\./g, "-");

      // Public paths (all go through herp API / same origin)
      const uiPath = `/apps/${safeName}/ui`;
      const apiPath = `/apps/${safeName}/api`;

      console.log("App available under", app.name, "UI:", uiPath, "API:", apiPath);


      // UI proxy: maps /apps/<app>/ui/*  ->  http://<app>:<port>/*
      fastify.register(FastifyProxy, {
        upstream: `http://${app.host}:${app.port}`,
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

      // API proxy: maps /apps/<app>/api/*  ->  http://<app>:<port>/api/*
      fastify.register(FastifyProxy, {
        upstream: `http://${app.host}:${app.port}`,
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