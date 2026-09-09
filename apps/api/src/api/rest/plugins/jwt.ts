import type { FastifyInstance } from "fastify";
import FastifyJwt from "@fastify/jwt";
import * as Configs from '../../../serverconfig/index.js';
import UserService from "../../../system/user/UserService.js";
import User from "../../../system/user/User.js";
import { timed } from "../../../system/utils/requestTiming.js";

// using declaration merging, add your plugin props to the appropriate fastify interfaces
declare module 'fastify' {
    interface FastifyRequest {
      User: User;
    }

    interface FastifyInstance {
        authenticate: (request: any, reply: any, done: any) => void;
        authenticateService: (request: any, reply: any, done: any) => void;
        authenticateMedia: (request: any, reply: any, done: any) => void;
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

                timed("auth", () => UserService.getInstance().getUserById(request.user["id"]))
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


    /**
     * Authenticator for browser-native media loads (`<img>` / `<video>` /
     * `<object>` / download links) — those cannot attach an Authorization
     * header. Accepts exactly the same credential as `authenticate` (a
     * short-lived ACCESS token, never the refresh token): either from the
     * header, or from the `x-accessToken` httpOnly cookie mirrored at
     * login/refresh (users.ts). Only wired for the read-only media GETs
     * listed in auth.ts, so the auto-sent cookie can never authorize
     * mutations; the resolvers still run their permission checks.
     */
    fastify.decorate("authenticateMedia", function(request, reply, done) {
        const unauthorized = (reason?: string) => {
            reply.code(401).send({ reason: reason ?? "unauthorized" });
            done(new Error("unauthorized"));
        };

        const loadUser = (tokenData: {id: string; access?: boolean}) => {
            if (!tokenData.access) {
                return unauthorized();
            }
            timed("auth", () => UserService.getInstance().getUserById(tokenData.id))
                .then(user => {
                    request.User = user;
                    done();
                })
                .catch(err => {
                    done(err);
                });
        };

        if (request.headers.authorization) {
            request
                .jwtVerify()
                .then(loadUser)
                .catch((err: Error) => unauthorized(err?.message));
            return;
        }

        const cookieToken = request.cookies?.["x-accessToken"];
        if (!cookieToken) {
            return unauthorized();
        }
        try {
            loadUser(fastify.jwt.verify(cookieToken));
        } catch (err) {
            unauthorized((err as Error)?.message);
        }
      });


    fastify.decorate("authenticateService", function (request, reply, done) {
        request
        .jwtVerify()
        .then((tokenData: { id: string; access?: boolean; sid?: string }) => {
            if (!tokenData.access) {
                reply.code(401).send({ reason: "unauthorized" });
                return done(new Error("unauthorized"));
            }

            // Extract requested app from URL (works even for proxy wildcard routes)
            const m = (request.url || "").match(/^\/apps\/([^/]+)\/api(\/|$)/);
            const requestedService = m?.[1];

            // If token is app-bound, enforce match.
            if (tokenData.sid && requestedService && tokenData.sid !== requestedService) {
                reply.code(403).send({ reason: "forbidden" });
                return done(new Error("forbidden"));
            }

            timed("auth", () => UserService.getInstance().getUserById(request.user["id"]))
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