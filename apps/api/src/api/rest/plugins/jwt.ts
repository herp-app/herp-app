import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import FastifyJwt from "@fastify/jwt";
import * as Configs from '../../../serverconfig/index.js';
import UserService, { type IAccessTokenClaims, type RequestCredential } from "../../../system/user/UserService.js";
import User from "../../../system/user/User.js";
import { timed } from "../../../system/utils/requestTiming.js";

/**
 * @file JWT authentication of the REST api: registers @fastify/jwt and the `authenticate` (core
 * access tokens), `authenticateService` (app-bound embedded tokens) and `authenticateMedia` (asset
 * GETs that may also use the `x-accessToken` cookie) decorators. Every request is marked with the
 * credential that authenticated it, and deleted users are refused. `bearerFromHeader` and
 * `isCoreToken` are shared with resolvers that check a token themselves.
 */

type AuthenticationDone = (error?: Error) => void;
type Authenticator = (request: FastifyRequest, reply: FastifyReply, done: AuthenticationDone) => void;

// using declaration merging, add your plugin props to the appropriate fastify interfaces
declare module 'fastify' {
    interface FastifyRequest {
        User: User;
        /** Which credential authenticated the request (an api key, an access token, or an app acting
       *  as a user), so a resolver can refuse a credential regardless of the header scheme it
       *  arrived in. */
        credential?: RequestCredential;
    }

    interface FastifyInstance {
        authenticate: Authenticator;
        authenticateService: Authenticator;
        authenticateMedia: Authenticator;
    }
}

/**
 * The token of an `Authorization: Bearer <token>` header value, read the way @fastify/jwt reads
 * it: the scheme in any case, one space, the token. Any other header carries none.
 */
export function bearerFromHeader(authorization: string | undefined): string | undefined {
    if (!authorization || !/^Bearer\s/i.test(authorization)) {
        return undefined;
    }
    const parts = authorization.split(" ");
    return parts.length === 2 ? parts[1] : undefined;
}

/** The bearer token of a request's Authorization header (see bearerFromHeader). */
function bearerToken(request: FastifyRequest): string | undefined {
    return bearerFromHeader(request.headers.authorization);
}

/**
 * Authenticates a request with an access token, checked through UserService.verifyAccessToken —
 * the check the websocket namespaces use as well — and loads the user it names onto
 * `request.User`. A token that does not verify answers 401, which makes the web client refresh its
 * access token and retry. `allow` may still refuse a verified token (403).
 */
function authenticateWithToken(
    token: string | undefined,
    request: FastifyRequest,
    reply: FastifyReply,
    done: AuthenticationDone,
    allow?: (claims: IAccessTokenClaims) => boolean,
): void {
    let claims: IAccessTokenClaims;
    try {
        claims = UserService.getInstance().verifyAccessToken(token ?? "");
    } catch (err) {
        reply.code(401).send({ reason: (err as Error)?.message ?? "unauthorized" });
        return done(new Error("unauthorized"));
    }

    if (allow && !allow(claims)) {
        reply.code(403).send({ reason: "forbidden" });
        return done(new Error("forbidden"));
    }

    timed("auth", () => UserService.getInstance().getUserById(claims.id))
        .then((user) => {
            // A deleted user's tokens stay signed until they expire; the user cache is dropped on
            // every user write, so the flag read here is current.
            if (user.values.deleted === true) {
                reply.code(401).send({ reason: "unauthorized" });
                return done(new Error("unauthorized"));
            }
            request.User = user;
            request.credential = { kind: "accessToken", paired: claims.src === "pair" };
            done();
        })
        .catch((err) => done(err));
}

/**
 * Whether a token may authenticate a core route: an embedded token is bound to one app's api
 * (`sid`) and reaches no core route, so an app that obtains it cannot act as the user elsewhere.
 */
export function isCoreToken(claims: IAccessTokenClaims): boolean {
    return !claims.sid;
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

    fastify.decorate("authenticate", function (request, reply, done) {
        authenticateWithToken(bearerToken(request), request, reply, done, isCoreToken);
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
    fastify.decorate("authenticateMedia", function (request, reply, done) {
        const token = request.headers.authorization
            ? bearerToken(request)
            : request.cookies?.["x-accessToken"];
        authenticateWithToken(token, request, reply, done, isCoreToken);
    });


    /**
     * Authenticator for an app's api (`/apps/<app>/api/*`). An embedded token is bound to one app
     * (`sid`, see the embedded-token route) and authenticates that app's api only.
     */
    fastify.decorate("authenticateService", function (request, reply, done) {
        // Extract requested app from URL (works even for proxy wildcard routes)
        const requestedService = (request.url || "").match(/^\/apps\/([^/]+)\/api(\/|$)/)?.[1];

        authenticateWithToken(bearerToken(request), request, reply, done,
            (claims) => !(claims.sid && requestedService && claims.sid !== requestedService));
    });

}
