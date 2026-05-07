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

    interface FastifyInstance {
        authenticate: (request: any, reply: any, done: any) => void;
        authenticateService: (request: any, reply: any, done: any) => void;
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
                reply.code(401).send({ reason: err?.message ?? "unauthorized" });
                done(new Error("unauthorized"));
            });
      });


    fastify.decorate("authenticateService", function (request, reply, done) {
        request
        .jwtVerify()
        .then((tokenData: { id: string; access?: boolean; sid?: string }) => {
            if (!tokenData.access) {
                reply.code(401).send({ reason: "unauthorized" });
                return done(new Error("unauthorized"));
            }

            // Extract requested service from URL (works even for proxy wildcard routes)
            const m = (request.url || "").match(/^\/services\/([^/]+)\/api(\/|$)/);
            const requestedService = m?.[1];

            // If token is service-bound, enforce match.
            if (tokenData.sid && requestedService && tokenData.sid !== requestedService) {
                reply.code(403).send({ reason: "forbidden" });
                return done(new Error("forbidden"));
            }

            UserService.getInstance()
                .getUserById(request.user["id"])
                .then((user) => {
                    request.User = user;
                    done();
                })
                .catch((err) => done(err));
        })
        .catch((err) => {
            reply.code(401).send({ reason: err?.message ?? "unauthorized" });
            done(new Error("unauthorized"));
        });
    });

}