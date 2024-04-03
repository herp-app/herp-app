import { FastifyInstance } from "fastify";
import * as Configs from '../../../serverconfig';
import FastifyAuth from "@fastify/auth";


export function pluginAuth(fastify: FastifyInstance) {
    fastify.register(FastifyAuth).after(() => {

    fastify.addHook('onRequest', (request, reply, done) => {
      const noAuthenticationList: Array<string | RegExp> = [
        /^\/documentation/,
        "/api/users/login",
        "/api/users/logout",
        "/api/users/refresh",
        /^\/install/,
        "/api/startRunner",
        "/api/services/register",
      ];

      const authenticationList: Array<string | RegExp> = [
          "/api"
      ];
      
      for (const matcher of noAuthenticationList) {
          if (request?.routeOptions.url && request.routeOptions.url.match(matcher)) {
              return done();
          }
      }

      let authenticate = false;
      for (const matcher of authenticationList) {
        if (request?.routeOptions.url && request.routeOptions.url.match(matcher)) {
            authenticate = true;
        }
      }

      if (authenticate) {
        
        //@ts-ignore
        fastify.auth([
          //@ts-ignore
          fastify.apiKey,
          //@ts-ignore
          fastify.authenticate, // has to be last one because it sends an error message and code 401 to refresh the access token.
        ], {
          relation: 'or' // default relation
        })(request, reply, done);
      } else {
        done();
      }


    });
  
  });

}