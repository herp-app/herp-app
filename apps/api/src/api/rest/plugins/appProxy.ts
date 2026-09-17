import type { FastifyInstance, FastifyReply } from "fastify";
import * as Configs from '../../../serverconfig/index.js';
import User from "../../../system/user/User.js";
import AppService from "../../../system/apps/AppService.js";
import FastifyProxy from '@fastify/http-proxy';
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";
import { appSafeName } from "herp-types/utils";

// using declaration merging, add your plugin props to the appropriate fastify interfaces
declare module 'fastify' {
    interface FastifyRequest {
      User: User;
    }
  }

/**
 * A failed upstream request answers with reply-from's own status (502/503/504)
 * and a log line that names the app, the path and the error code — reply-from's
 * default hands the bare error to the error handler, which logs it without any
 * of that (often with an empty message when the client aborted the request).
 */
function proxyErrorHandler(appName: string, upstream: string) {
    return (reply: FastifyReply, { error }: { error: Error }) => {
        const failure = error as Error & { code?: string; statusCode?: number };
        const status = failure.statusCode ?? 502;
        SystemLogMessageService.getInstance().log({
            message: `App proxy to "${appName}" (${upstream}) failed for ${reply.request.method} ${reply.request.url}: ${failure.code ?? failure.name}${failure.message ? ` — ${failure.message}` : ""}`,
            variant: status >= 500 ? "error" : "warning",
            source: "server",
            category: "administration",
            readableOnUi: false,
            details: failure.stack,
        });
        reply.status(status).send({ message: `App "${appName}" is not reachable (${failure.code ?? status}).` });
    };
}

export function pluginServiceProxy(fastify: FastifyInstance) {

    const apps = AppService.getInstance().getApps();

    for (const app of apps.data) {
      const safeName = appSafeName(app.name);

      // An app record without an instance (no host, no port — deployed as configuration
      // before the app was ever installed here) has nothing to proxy to. Registering a proxy
      // with `http://undefined:undefined` would throw and take the whole api down at boot.
      if (!app.host || !app.port) {
        console.warn(`App "${app.name}" has no host or port yet — no proxy registered until it is installed.`);
        continue;
      }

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
          onError: proxyErrorHandler(app.name, `http://${app.host}:${app.port}`),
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
          onError: proxyErrorHandler(app.name, `http://${app.host}:${app.port}`),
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