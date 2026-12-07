import type { FastifyInstance, FastifyReply } from "fastify";
import type { IPairingTokenRequest, IPairRequest, IRefreshTokenBody } from "herp-types";
import UserService from "../../../system/user/UserService.js";
import DeviceSessionResolver from "../../../resolvers/DeviceSessionResolver.js";
import ApiKeyResolver from "../../../resolvers/ApiKeyResolver.js";
import TenantResolver from "../../../resolvers/TenantResolver.js";
import { bearerFromHeader } from "../plugins/jwt.js";
import Bcrypt from "bcryptjs";
import * as Configs from "../../../serverconfig/index.js";
import { addSeconds } from "date-fns";
import { selfUserValues } from "../../../system/user/userProjections.js";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";

/**
 * @file REST routes of the user session: password login, logout and token refresh for browsers
 * (cookies) and for phones (refresh token in the body), the media cookie a cookie-less page needs
 * for `<img>` assets, phone pairing (mint, poll and cancel a one-time pairing token, then
 * `POST /api/users/pair`), the signed-in user's info (with the request tenant and its zone), and whether they may issue api keys for other
 * users (the api key form asks it). Refusals the client handles itself carry
 * `readableOnUi: false`; a session check that fails for transient reasons answers 503, never 401.
 */

/**
 * Mirror of the short-lived access token as an httpOnly cookie. Read ONLY by
 * the media authenticator (jwt.ts `authenticateMedia`) for browser-native
 * loads (`<img>` / `<video>` / `<object>` / downloads) that cannot attach the
 * Authorization header — the general `authenticate` keeps ignoring cookies,
 * so the auto-sent cookie can never authorize mutations (CSRF). Same TTL as
 * the header token; refreshed whenever /users/refresh rotates it, and set from
 * the Bearer token by /users/media-cookie for pages that keep it in memory.
 */
function setAccessCookie(reply: FastifyReply, accessToken: string) {
    reply.setCookie('x-accessToken', accessToken, {
        path: '/',
        secure: false,
        httpOnly: true,
        sameSite: true,
        maxAge: Configs.getServerConfigs().jwtAccessExpiration,
    });
}

/**
 * The answer of refresh and logout when the refresh token could not be checked at all (database
 * unreachable, timeout). 401 is reserved for a token that is invalid or revoked, because clients
 * end their session on it — a 90-day phone session must survive a database blip.
 */
function sessionCheckUnavailable(reply: FastifyReply, error: unknown) {
    SystemLogMessageService.getInstance().logFromUnknownError(error);
    return reply.header('cache-control', 'no-store').status(503).send({ error: "session check unavailable", readableOnUi: false });
}

export function routeUsers(fastify: FastifyInstance) {


    // Login
    fastify.route<{Body: {email: string, password: string, remember?: boolean, deviceName?: string, deviceId?: string}}>({
        method: 'POST',
        url: '/api/users/login',
        schema: {
            description: 'Get own user data',
            tags: ['users'],
            body: {
                type: 'object',
                properties: {
                    email: { type: 'string' },
                    password: { type: 'string' },
                    remember: { type: 'boolean' },
                    deviceName: { type: 'string' },
                },
                additionalProperties: false
            },
            response: 200,
        },
        handler: async function (request, reply) {
            const body = request.body;

            // Resolve user, but never leak whether the email exists — both unknown email
            // and wrong password collapse into the same generic 401.
            let user;
            try {
                user = await UserService.getInstance().getUserByEmail(body.email);
            } catch {
                return reply.status(401).send({});
            }

            if (Bcrypt.compareSync(body.password, user.password)) {
                const tokens = await UserService.getInstance().loginAccessToken({
                    user,
                    deviceName: body.deviceName,
                    remember: body.remember,
                });

                reply.setCookie('x-refreshToken', tokens.refreshToken, {
                    path: '/',
                    secure: false, // send cookie over HTTPS only
                    httpOnly: true,
                    sameSite: true, // alternative CSRF protection
                    expires: body.remember ? addSeconds(new Date(), Configs.getServerConfigs().jwtRefreshExpiration) : undefined,
                });
                setAccessCookie(reply, tokens.accessToken);
                reply.status(200).send({token: tokens.accessToken, refreshToken: tokens.refreshToken});

            } else {
                reply.status(401).send({});
            }
        }
    });


    // Logout
    fastify.route<{Body: IRefreshTokenBody | null}>({
        method: 'POST',
        url: '/api/users/logout',
        schema: {
            description: 'Logout and clear user data. Clients without cookies (phones) send their refresh token in the body.',
            tags: ['users'],
            response: 200,
            // A missing body validates as null (Fastify 5); the web posts `{}` and uses the cookie.
            body: {
                type: ['object', 'null'],
                properties: {
                    refreshToken: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const bodyToken = request.body?.refreshToken;
            if (bodyToken) {
                let loggedOut: boolean;
                try {
                    loggedOut = await DeviceSessionResolver.getInstance().logout(bodyToken);
                } catch (error) {
                    // The session could not be checked (database down): no verdict, the phone retries.
                    return sessionCheckUnavailable(reply, error);
                }
                if (!loggedOut) {
                    return reply.status(401).send({error: "no valid refresh token"});
                }
                return reply.status(200).send({ message: 'Logged out successfully' });
            }

            const cookieToken = request.cookies["x-refreshToken"];
            if (cookieToken) {
                setTimeout(() => {
                    DeviceSessionResolver.getInstance().logout(cookieToken).catch(() => undefined);
                }, 1000);
            }
            reply.clearCookie('x-refreshToken').clearCookie('x-accessToken').send({ message: 'Logged out successfully' });
        }
    });


    // refresh
    fastify.route<{Body: IRefreshTokenBody | null}>({
        method: 'POST',
        url: '/api/users/refresh',
        schema: {
            description: 'Get a new accessToken. Clients without cookies (phones) send their refresh token in the body.',
            tags: ['users'],
            response: 200,
            // A missing body validates as null (Fastify 5); the web posts `{}` and uses the cookie.
            body: {
                type: ['object', 'null'],
                properties: {
                    refreshToken: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const bodyToken = request.body?.refreshToken;
            const refreshToken = bodyToken || request.cookies["x-refreshToken"];
            let refreshed: { token: string } | undefined;
            try {
                refreshed = refreshToken ? await DeviceSessionResolver.getInstance().refresh(refreshToken) : undefined;
            } catch (error) {
                // 401 means "this session is over" and makes clients drop it; a failed check
                // (database down, timeout) must not, so it answers 503.
                return sessionCheckUnavailable(reply, error);
            }
            if (!refreshed) {
                return reply.status(401).send({error: "no valid refresh token"});
            }

            if (bodyToken) {
                // A phone keeps its tokens itself: no cookies, and nothing a cache may keep.
                return reply.header('cache-control', 'no-store').status(200).send({token: refreshed.token});
            }
            setAccessCookie(reply, refreshed.token);
            reply.status(200).send({token: refreshed.token});
        }
    });


    // Media cookie: a page that holds its access token in memory (the mobile entry, whose token
    // comes from the phone's shell) mirrors it into the cookie browser-native media loads read.
    fastify.route({
        method: 'POST',
        url: '/api/users/media-cookie',
        schema: {
            description: 'Mirror the Bearer access token into the x-accessToken cookie for media loads. Mints nothing.',
            tags: ['users'],
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const result = DeviceSessionResolver.getInstance().mediaCookieToken({
                credential: request.credential,
                bearer: bearerFromHeader(request.headers.authorization),
            });
            reply.header('cache-control', 'no-store');
            if ('reason' in result) {
                // Never 401: the web client would refresh its access token and retry.
                return reply.status(403).send({ reason: result.reason, readableOnUi: false });
            }
            setAccessCookie(reply, result.token);
            return reply.status(204).send();
        }
    });


    // Pairing token: the signed-in browser mints a one-time token for the QR code a phone scans.
    fastify.route<{Body: IPairingTokenRequest}>({
        method: 'POST',
        url: '/api/users/pairing-token',
        schema: {
            description: 'Mint a one-time pairing token for connecting a phone. Requires the password again.',
            tags: ['users'],
            security: [{ "Authorization": [] }],
            body: {
                type: 'object',
                properties: {
                    password: { type: 'string', minLength: 1, maxLength: 1024 },
                },
                required: ['password'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const result = await DeviceSessionResolver.getInstance().createPairingToken({
                user: request.User,
                credential: request.credential,
                tenant: request.tenant,
                password: request.body.password,
            });
            reply.header('cache-control', 'no-store');
            if ('reason' in result) {
                // Never 401: the web client would refresh its access token and retry. The dialog
                // shows the refusal inline, so the global message interceptor stays quiet.
                return reply.status(403).send({ reason: result.reason, readableOnUi: false });
            }
            reply.status(200).send(result);
        }
    });

    fastify.route({
        method: 'GET',
        url: '/api/users/pairing-token',
        schema: {
            description: 'State of the own pairing token (pending, consumed by a device, or none)',
            tags: ['users'],
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            const status = DeviceSessionResolver.getInstance().getPairingStatus(request.User);
            reply.header('cache-control', 'no-store').status(200).send(status);
        }
    });

    fastify.route({
        method: 'DELETE',
        url: '/api/users/pairing-token',
        schema: {
            description: 'Drop the own pairing token',
            tags: ['users'],
            security: [{ "Authorization": [] }],
        },
        handler: async function (request, reply) {
            DeviceSessionResolver.getInstance().cancelPairingToken(request.User);
            reply.header('cache-control', 'no-store').status(200).send({});
        }
    });


    // Pair: a phone exchanges the scanned pairing token for its own device session. Public.
    fastify.route<{Body: IPairRequest}>({
        method: 'POST',
        url: '/api/users/pair',
        schema: {
            description: 'Exchange a pairing token for a device session (phone app)',
            tags: ['users'],
            body: {
                type: 'object',
                properties: {
                    token: { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' },
                    deviceName: { type: 'string', minLength: 1, maxLength: 80, pattern: '\\S' },
                },
                required: ['token', 'deviceName'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const result = await DeviceSessionResolver.getInstance().pair(request.body);
            reply.header('cache-control', 'no-store');
            if ('reason' in result) {
                return reply.status(401).send({ reason: result.reason, readableOnUi: false });
            }
            reply.status(200).send(result);
        }
    });

    // Whether the caller may issue api keys for other users: the api key form offers the choice of
    // the user only then.
    fastify.route({
        method: 'GET',
        url: '/api/users/api-keys/issue-info',
        schema: {
            description: 'Whether the caller may issue api keys for other users (administrators only)',
            tags: ['users'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        handler: async function (request, reply) {
            reply.status(200).send(await ApiKeyResolver.getInstance().getIssueInfo(request.User));
        }
    });

    // User Info
    fastify.route({
        method: 'GET',
        url: '/api/users/info',
        schema: {
            description: 'Get own user data',
            tags: ['users'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ]
        },
        
        handler: async function (request, reply) {
            // The caller's own projection: identity, language, time zone and roles in stored order (the
            // personal role first), never the password hash the authenticated User carries.
            // The request tenant comes with its zone, so the web knows the tenant zone also for a
            // role that cannot read the tenant list.
            reply.status(200).send({
                user: selfUserValues(request.User),
                tenant: await TenantResolver.getInstance().getRequestTenant(request.tenant),
            });
        }
    });
}