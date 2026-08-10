import type { FastifyInstance } from "fastify";
import FastifyAuth from "@fastify/auth";


export function pluginAuth(fastify: FastifyInstance) {
    fastify.register(FastifyAuth).after(() => {

    fastify.addHook('onRequest', (request, reply, done) => {
      const noAuthenticationList: Array<string | RegExp> = [
        /^\/documentation/,
        "/api/users/login",
        "/api/users/logout",
        "/api/users/refresh",
        /^\/api\/install/,
        "/api/startRunner",
        "/api/services/register",
        // A liveness probe carries no data — and the core updater polls it from a container
        // that has no credentials to present.
        "/api/health",
        // The update candidate's report: it has no user (it never installed one), what it has is
        // the one-time token the running update injected — the handler refuses everything else.
        "/api/system/update/report",

        // Service request authentication
        /^\/api\/services\/[^/]+\/embedded-token$/,
        /^\/services\/[^/]+\/ui(\/|$)/,
        // Public service-served images (no sensitive data, must be loadable via <img>)
        /^\/services\/[^/]+\/api\/image\/[^/]+$/,
      ];

      const authenticationList: Array<string | RegExp> = [
          "/api",
          /^\/services\/[^/]+\/api(\/|$)/,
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
            })(request, reply, done);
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
          (request?.routeOptions.url && request.routeOptions.url.match(/^\/services\/[^/]+\/api(\/|$)/)) ||
          (request.url || "").match(/^\/services\/[^/]+\/api(\/|$)/);

        //@ts-ignore
        fastify.auth([
          //@ts-ignore
          fastify.apiKey,
          //@ts-ignore
          isServiceApi ? fastify.authenticateService : fastify.authenticate, // has to be last one because it sends an error message and code 401 to refresh the access token.
        ], {
          relation: 'or' // default relation
        })(request, reply, done);
      } else {
        done();
      }


    });
  
  });

}