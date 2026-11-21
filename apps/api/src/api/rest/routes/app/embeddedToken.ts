import type { FastifyInstance } from 'fastify';
import AppService from '../../../../system/apps/AppService.js';
import DeviceSessionResolver from '../../../../resolvers/DeviceSessionResolver.js';
import { appSafeName } from 'herp-types/utils';

/**
 * @file App route of the embedded token (`POST /api/apps/:appName/embedded-token`). The token is
 * short-lived and bound to one app. It is minted from a core Bearer access token or, only without
 * an Authorization header, from the refresh cookie. Revoked devices and deleted users get 401.
 */

export function routeAppEmbeddedToken(fastify: FastifyInstance) {
    fastify.route({
        method: "POST",
        url: "/api/apps/:appName/embedded-token",
        schema: {
            description: "Mint a short-lived embedded access token for a specific app. Authenticated by a Bearer access token, or without an Authorization header by the refresh cookie.",
            tags: ["apps"],
            response: {
                200: {
                    type: "object",
                    properties: {
                        token: { type: "string" },
                        expiresIn: { type: "number" },
                    },
                    required: ["token", "expiresIn"],
                },
                404: {},
                401: {},
            },
        },
        handler: async function (request, reply) {
            try {
                // The route is public: the resolver checks the credential itself — a core access
                // token in the Authorization header (a page holding its token in memory, like the
                // mobile entry), or without that header the refresh cookie, which must still hold.
                const user = await DeviceSessionResolver.getInstance().embeddedTokenUser({
                    authorization: request.headers.authorization,
                    refreshToken: request.cookies["x-refreshToken"],
                });
                if (!user) {
                    return reply.status(401).send({ error: "no valid credential" });
                }

                const serviceNameRaw = (request.params as { appName?: string } | undefined)?.appName;
                const safeName = serviceNameRaw ? appSafeName(serviceNameRaw) : undefined;

                // Ensure app exists (registry)
                const apps = AppService.getInstance().getApps();
                const app = apps.data.find((s) => s.name === serviceNameRaw || appSafeName(s.name) === safeName);
                if (!app) {
                    return reply.status(404).send({ error: "unknown app" });
                }

                // Minimal now: app-bound token, very short TTL.
                const EMBEDDED_TTL_SECONDS = 120; // 2 minutes

                // Sign embedded access token using fastify-jwt (same secret)
                const token = fastify.jwt.sign(
                    {
                        id: user.id.toString(),
                        access: true,
                        embedded: true,
                        sid: safeName, // must match /apps/<sid>/api/*
                    },
                    { expiresIn: EMBEDDED_TTL_SECONDS }
                );

                return reply.status(200).send({ token, expiresIn: EMBEDDED_TTL_SECONDS });
            } catch (err) {
                return reply.status(401).send({ error: "no valid refresh token" });
            }
        },
    });
}
