import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as Configs from '../../../serverconfig/index.js';
import User from "../../../system/user/User.js";
import AppService from "../../../system/apps/AppService.js";
import FastifyProxy from '@fastify/http-proxy';
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";
import { APP_CALLER_HEADER, appSafeName } from "herp-types/utils";

// using declaration merging, add your plugin props to the appropriate fastify interfaces
declare module 'fastify' {
    interface FastifyRequest {
      User: User;
    }
  }

/** The address an app is reachable at, when it has one. */
export interface AppUpstream {
    name: string;
    host?: string;
    port?: number | string;
}

/** Where the proxy looks an app up — the app service, or a fake in a spec. */
export type AppLookup = (safeName: string) => AppUpstream | undefined;

type AppRequest = FastifyRequest<{ Params: { app: string } }>;

/**
 * A failed upstream request answers with reply-from's own status (502/503/504)
 * and a log line that names the app, the path and the error code — reply-from's
 * default hands the bare error to the error handler, which logs it without any
 * of that (often with an empty message when the client aborted the request).
 */
function proxyErrorHandler(lookup: AppLookup) {
    return (reply: FastifyReply, { error }: { error: Error }) => {
        const failure = error as Error & { code?: string; statusCode?: number };
        const status = failure.statusCode ?? 502;
        const safeName = (reply.request as AppRequest).params.app;
        const app = lookup(safeName);
        const appName = app?.name ?? safeName;
        const upstream = app ? upstreamOf(app) : "unknown";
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

function upstreamOf(app: AppUpstream): string {
    return `http://${app.host}:${app.port}`;
}

/** The apps as the service holds them NOW — an app installed after boot is in the list. */
function lookupInAppService(): AppLookup {
    return (safeName) => {
        const app = AppService.getInstance().getApps().data.find((entry) => appSafeName(entry.name) === safeName);
        return app ? { name: app.name, host: app.host, port: app.port } : undefined;
    };
}

/**
 * Proxies `/apps/<app>/ui/*` to an app's root and `/apps/<app>/api/*` to its `/api`.
 *
 * One route per kind, with the app as a wildcard: the upstream is looked up per request, so
 * an app installed, re-registered or moved after the api came up is reached without a
 * restart — registering a fixed upstream per app at boot left a fresh install unreachable
 * until the next start. An unknown app answers 404, one without an instance yet 503.
 */
export function pluginServiceProxy(fastify: FastifyInstance, lookup: AppLookup = lookupInAppService()) {

    const kinds: Array<{ kind: "ui" | "api"; rewritePrefix: string; websocket: boolean }> = [
        // UI proxy: maps /apps/<app>/ui/*  ->  http://<app>:<port>/*
        { kind: "ui", rewritePrefix: "/", websocket: true },
        // API proxy: maps /apps/<app>/api/*  ->  http://<app>:<port>/api/*
        { kind: "api", rewritePrefix: "/api", websocket: false },
    ];

    for (const { kind, rewritePrefix, websocket } of kinds) {
        fastify.register(FastifyProxy, {
            // No fixed upstream: `getUpstream` names it per request.
            upstream: "",
            prefix: `/apps/:app/${kind}`,
            rewritePrefix,
            websocket,
            http2: false,
            preHandler: (request, reply, done) => {
                const safeName = (request as AppRequest).params.app;
                const app = lookup(safeName);
                if (!app) {
                    reply.status(404).send({ message: `No app "${safeName}" is installed.` });
                    return;
                }
                if (!app.host || !app.port) {
                    reply.status(503).send({ message: `App "${app.name}" has no running instance yet.` });
                    return;
                }
                done();
            },
            replyOptions: {
                getUpstream: (request) => {
                    const app = lookup((request as AppRequest).params.app);
                    return app ? upstreamOf(app) : "";
                },
                onError: proxyErrorHandler(lookup),
                rewriteRequestHeaders: (req, headers) => {
                    // The user the core authenticated travels along under its own header, so an
                    // app can act in that user's name; whatever a client sent under it is dropped.
                    const { [APP_CALLER_HEADER]: _claimed, ...forwarded } = headers;
                    const caller = req.User?._hid ? String(req.User._hid) : undefined;
                    return {
                        ...forwarded,
                        "x-forwarded-host": req.headers.host ?? "",
                        "x-forwarded-proto": req.protocol ?? "http",
                        "x-forwarded-prefix": `/apps/${(req as AppRequest).params.app}/${kind}`,
                        host: req.headers.host ?? headers.host,
                        ...(caller ? { [APP_CALLER_HEADER]: caller } : {}),
                    };
                },
            },
        });
    }

}
