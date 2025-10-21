import type { FastifyInstance } from "fastify";
import FastifyJwt from "@fastify/jwt";
import * as Configs from '../../../serverconfig/index.js';
import UserService from "../../../system/user/UserService.js";
import User from "../../../system/user/User.js";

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

    fastify.decorate("authenticate", function(request, reply, done) {
        request
            .jwtVerify()
            .then((tokenData: {id: string; access?: boolean}) => {
                if (!tokenData.access) {
                    reply.code(401).send({reason: "unauthorized"});
                    return done(new Error("unauthorized"));
                }

                UserService
                    .getInstance()
                    .getUserById(request.user["id"])
                    .then(user => {
                        request.User = user;
                        done();
                    })
                    .catch(err => {
                        done(err);
                    });
            })
            .catch(err => {
                done(err);
            });
      });

}