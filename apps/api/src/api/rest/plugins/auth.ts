import type { FastifyInstance } from "fastify";
import FastifyAuth from "@fastify/auth";
import { applyDelegatedUser } from "./delegatedUser.js";

/**
 * @file The global authentication gate: every request outside the public list (login, logout,
 * refresh, phone pairing, install, health, app registration, docs, …) must pass the api-key or
 * the JWT check. String entries match unanchored, so a public route that shares a prefix with a
 * protected one (`/api/users/pair` vs `/api/users/pairing-token`) needs an anchored RegExp.
 * Read-only media GETs (asset blobs, previews and versions, files of workflow tasks, an app's ui)
 * also accept the media cookie, because browser-native loads cannot send the Authorization header.
 * A request signed by an app's key that carries a user token then becomes a request of that user
 * (plugins/delegatedUser).
 */

export function pluginAuth(fastify: FastifyInstance) {
    fastify.register(FastifyAuth).after(() => {

        fastify.addHook('onRequest', (request, reply, done) => {
            const noAuthenticationList: Array<string | RegExp> = [
                /^\/documentation/,
                "/api/users/login",
                "/api/users/logout",
                "/api/users/refresh",
                // A phone exchanges its one-time pairing token here; it has no session yet. Anchored on
                // purpose: string entries match unanchored, so "/api/users/pair" would also open
                // "/api/users/pairing-token", which mints tokens and must stay authenticated.
                /^\/api\/users\/pair$/,
                /^\/api\/install/,
                "/api/startRunner",
                "/api/apps/register",
                // A liveness probe carries no data — and the core updater polls it from a container
                // that has no credentials to present.
                "/api/health",
                // The update candidate's report: it has no user (it never installed one), what it has is
                // the one-time token the running update injected — the handler refuses everything else.
                "/api/system/update/report",

                // App request authentication
                /^\/api\/apps\/[^/]+\/embedded-token$/,
                // Public app-served images (no sensitive data, must be loadable via <img>)
                /^\/apps\/[^/]+\/api\/image\/[^/]+$/,
            ];

            const authenticationList: Array<string | RegExp> = [
                "/api",
                /^\/apps\/[^/]+\/api(\/|$)/,
            ];
      
            for (const matcher of noAuthenticationList) {
                if (request?.routeOptions.url && request.routeOptions.url.match(matcher)) {
                    return done();
                }
                if (typeof matcher !== "string" && (request.url || "").match(matcher)) {
                    return done();
                }
            }

            // Read-only asset media endpoints: loaded browser-natively (<img> /
            // <video> / <object> / download links), which cannot attach the
            // Authorization header. GET/HEAD only — writes stay header-authed.
            const mediaAuthenticationList: Array<RegExp> = [
                /^\/api\/assets\/[^/]+\/blob$/,
                /^\/api\/assets\/[^/]+\/preview$/,
                /^\/api\/assets\/[^/]+\/versions\/[^/]+\/blob$/,
                // A file uploaded to a workflow task (the task dialog's image preview).
                /^\/api\/workflows\/tasks\/[^/]+\/files\/[^/]+$/,
                // An app's pages and widget bundles (an <iframe>, a module import). The proxy refuses
                // every other method there and the app's core routes (appProxy.ts, proxyRefusal).
                /^\/apps\/[^/]+\/ui(\/|$)/,
            ];
            if (request.method === "GET" || request.method === "HEAD") {
                for (const matcher of mediaAuthenticationList) {
                    if (
                        (request?.routeOptions.url && request.routeOptions.url.match(matcher))
            || (request.url || "").split("?")[0].match(matcher)
                    ) {
                        //@ts-ignore
                        return fastify.auth([
                            //@ts-ignore
                            fastify.apiKey,
                            //@ts-ignore
                            fastify.authenticateMedia,
                        ], {
                            relation: 'or'
                        })(request, reply, (error?: Error | null) => error ? done(error) : applyDelegatedUser(request, reply, done));
                    }
                }
            }

            let authenticate = false;
            for (const matcher of authenticationList) {
                if (request?.routeOptions.url && request.routeOptions.url.match(matcher)) {
                    authenticate = true;
                }
                if (typeof matcher !== "string" && (request.url || "").match(matcher)) {
                    authenticate = true;
                }
            }

            if (authenticate) {
                const isServiceApi =
                    (request?.routeOptions.url && request.routeOptions.url.match(/^\/apps\/[^/]+\/api(\/|$)/)) ||
          (request.url || "").match(/^\/apps\/[^/]+\/api(\/|$)/);

                //@ts-ignore
                fastify.auth([
                    //@ts-ignore
                    fastify.apiKey,
                    //@ts-ignore
                    isServiceApi ? fastify.authenticateService : fastify.authenticate, // has to be last one because it sends an error message and code 401 to refresh the access token.
                ], {
                    relation: 'or' // default relation
                })(request, reply, (error?: Error | null) => error ? done(error) : applyDelegatedUser(request, reply, done));
            } else {
                done();
            }


        });
  
    });

}