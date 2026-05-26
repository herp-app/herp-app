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