import { FastifyInstance } from "fastify";
import FastifyJwt from "@fastify/jwt";
import * as Configs from '../../../serverconfig';
import UserService from "../../../system/user/UserService";
import User from "../../../system/user/User";

// using declaration merging, add your plugin props to the appropriate fastify interfaces
declare module 'fastify' {
    interface FastifyRequest {
      User: User;
    }
  }

export function pluginJwt(fastify: FastifyInstance) {

    fastify.register(FastifyJwt, {
        secret: Configs.getServerConfigs().jwtSecret,
        cookie: {
            cookieName: "x-refreshToken",
            signed: false,
        },
        sign: {
            expiresIn: Configs.getServerConfigs().jwtAccessExpiration,
        },
    });

    fastify.addHook("onRequest", async (request, reply) => {
        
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
                return;
            }
        }

        for (const matcher of authenticationList) {
            if (request?.routeOptions.url && request.routeOptions.url.match(matcher)) {
                try {
                    const tokenData = await request.jwtVerify() as {id: string; access?: boolean};
                    if (!tokenData.access) {
                        throw Error("Unauthorized");
                    }
                    const user = await UserService.getInstance().getUserById(request.user["id"]);
                    request.User = user;
                    return;
                } catch (err) {
                  reply.send(err);
                }
            }
        }
    });
}