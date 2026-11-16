import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type User from '../../../system/user/User.js';
import type { IApp } from '../../../system/apps/model/App.js';
import type { IAppPublishedPort, IAppSettingsUpdate } from 'herp-types';
import AppResolver from '../../../resolvers/AppResolver.js';
import { buildQueryParameters } from '../../../system/utils/query/QueryUtils.js';
import AppError from '../../../system/apps/AppError.js';
import AppService from '../../../system/apps/AppService.js';
import DeviceSessionResolver from '../../../resolvers/DeviceSessionResolver.js';
import { appSafeName } from 'herp-types/utils';

/**
 * @file REST routes of installable apps: listing, registration, install (with an optional body that
 * chooses the optional sidecars), update and uninstall,
 * readme and documentation (`GET /api/apps/:id/docs`), managed containers, ports, the choice of
 * optional sidecars after the install (`PUT /api/apps/:id/sidecars`) and tasks, and the short-lived app-bound embedded token
 * (`POST /api/apps/:appName/embedded-token`). That token is minted from a core Bearer access token
 * or, only without an Authorization header, from the refresh cookie; revoked devices and deleted
 * users get 401.
 *
 * The container log of an app (`GET /api/apps/:id/logs`) needs the right App logs. It is never
 * cached, and the tail is kept between 1 and 5000 lines ({@link clampLogTail}).
 *
 * App settings: holders of the right App settings read and save them under `/api/apps/:id/settings`; an app reads its
 * own under `/api/apps/self/settings` with its api key. That route is authenticated like every
 * other — deliberately not under the public `/api/apps/register` prefix — and not on the cloud
 * tunnel's allowlist.
 *
 * An app's refusal (AppError) — a registration under a taken name, an install the review never
 * armed — is answered with its reason through {@link replyServiceError}, not as a 500.
 *
 * The register route takes no authentication, but it reads an api-key signature when one comes
 * along: an installed app may only register again with its own key (see registerApp).
 */

/**
 * Answer a AppError with the status its cause deserves.
 *
 * A reachability problem is the server's (503); everything else is a condition of the request — no
 * newer version, not reviewed, review gone stale. Both go out with `readableOnUi: false` because the
 * update card renders the reason in place, the way the installation card does.
 */
export function replyServiceError(reply: FastifyReply, error: AppError): void {
    const unreachable = ['noConnection', 'runtimeUnavailable', 'runtimeError'].includes(error.status);
    const status = error.status === 'unauthorized' ? 401 : unreachable ? 503 : 400;
    reply.status(status).send({ message: error.message, readableOnUi: false });
}

/** The most lines one read of a container log answers, and how many when the client says nothing. */
export const MAX_LOG_TAIL = 5000;
export const DEFAULT_LOG_TAIL = 200;

/** A tail the server answers: a whole number between 1 and {@link MAX_LOG_TAIL}. */
export function clampLogTail(tail: number | undefined): number {
    if (tail === undefined) {
        return DEFAULT_LOG_TAIL;
    }
    return Math.min(MAX_LOG_TAIL, Math.max(1, Math.trunc(tail)));
}

/**
 * The user whose api key signed a request, or undefined. For the public register route: an app
 * that was never installed has no key and sends no valid signature, which is no reason to refuse
 * it there. A failed check leaves no user on the request (the key lookup sets it before the
 * signature is checked).
 */
async function signedBy(request: FastifyRequest): Promise<User | undefined> {
    if (!/^Signature\s/i.test(request.headers.authorization ?? '')) {
        return undefined;
    }
    try {
        await request.apiKeyVerify();
        return request.User;
    } catch {
        Reflect.deleteProperty(request, 'User');
        return undefined;
    }
}

export function routeApps(fastify: FastifyInstance) {
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string, q: string }}>({
        method: 'GET',
        url: '/api/apps',
        schema: {
            description: 'Get a list of all apps',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            querystring: {
                type: 'object',
                properties: {
                    limit: { type: "number" },
                    skip: { type: "number" },
                    sort: { type: "string" },
                    filter: { type: "string" },
                    q: { type: "string" },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const queryParams = buildQueryParameters({
                limit: request.query.limit,
                skip: request.query.skip,
                sort: request.query.sort,
                filter: request.query.filter,
                q: request.query.q,
            });
            const apps = await AppResolver.getInstance().getApps({
                user: request.User,
                ...queryParams,   
            });
            reply.status(200).send({
                data: apps.data,
                length: apps.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        },
    });
   
    // Static `self` wins over the `:id` parameter in the router; declared first all the same, so
    // reading the file says the same thing the router does.
    fastify.route({
        method: 'GET',
        url: '/api/apps/self/settings',
        schema: {
            description: 'The calling app\'s own settings: the stored values with schema defaults, and its secret settings in plain text. Only for an installed app, authenticated by its own api key.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            reply.header('cache-control', 'no-store');
            try {
                const result = await AppResolver.getInstance().getOwnSettings(request.User, request.credential);
                if ('refused' in result) {
                    // A person's session or someone else's key: 403. An app that is no longer
                    // installed holds a credential that should not exist: 401.
                    return reply.status(result.refused === 'notInstalled' ? 401 : 403).send({ reason: result.refused, readableOnUi: false });
                }
                reply.status(200).send(result);
            } catch (e) {
                // Stored settings that do not fit the schema: the reason, already logged once.
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/settings',
        schema: {
            description: 'The app\'s settings for the admin form: the schema with populated widgets and the values, plus the path and rule the stored values break when they do not fit. A secret setting shows only its status. Needs the right App settings.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const result = await AppResolver.getInstance().getSettings(request.params.id, request.User);
            reply.header('cache-control', 'no-store');
            reply.status(200).send(result);
        },
    });

    fastify.route<{ Params: { id: string }; Body: IAppSettingsUpdate }>({
        method: 'PUT',
        url: '/api/apps/:id/settings',
        schema: {
            description: 'Save the app\'s settings — the whole document; the last write wins. A secret setting takes { $secret: "set", value } or { $secret: "clear" }; its status or nothing keeps it. Needs the right App settings.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
            body: {
                type: 'object',
                properties: {
                    values: { type: 'object' },
                },
                required: ['values'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().setSettings(request.params.id, request.body, request.User);
                reply.header('cache-control', 'no-store');
                reply.status(200).send(result);
            } catch (e) {
                // An app that declares no settings.
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/apps/:id',
        schema: {
            description: 'Get one app. It carries `_can` with what the viewer may do with it (settings, logs).',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string"}
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const app = await AppResolver.getInstance().getServiceById(request.params.id, request.User);
            reply.status(200).send(app);
        },
    });

    fastify.route({
        method: 'POST',
        url: '/api/apps/register',
        schema: {
            description: 'Registers a new app',
            tags: ['apps'],
            response: 200,
        },
        handler: async function (request, reply) {
            try {
                const apps = await AppResolver.getInstance().registerApp({...request.body as IApp, type: "app"}, await signedBy(request));
                reply.status(200).send(apps);
            } catch (e) {
                // A refused registration (a name another app holds, say) is the author's to fix:
                // answered with the reason, not as an unknown server error.
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/install/:id',
        schema: {
            description: 'Check installation for an app',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            try {
                const apps = await AppResolver.getInstance().getInstallInfos(request.params.id, request.User);
                reply.status(200).send(apps);
            } catch (e) {
                if (e instanceof AppError) {
                    // The app is unreachable — an expected condition the install card handles
                    // inline. 503 (app unavailable) with readableOnUi:false: the client
                    // interceptor now honours that on 5xx too, so no toast; the card renders the reason.
                    reply.status(503).send({ message: e.message, readableOnUi: false });
                    return;
                }
                throw e;
            }
        },
    });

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

    fastify.route<{ Params: { id: string }; Body: { sidecars?: Record<string, boolean> } | undefined }>({
        method: 'POST',
        url: '/api/apps/install/:id',
        schema: {
            description: 'Install an app. The optional body chooses which optional sidecars run: { sidecars: { <name>: true | false } }. A sidecar without an entry follows its default.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false
            },
            body: {
                type: ['object', 'null'],
                properties: {
                    sidecars: {
                        type: 'object',
                        additionalProperties: { type: 'boolean' },
                    },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const options = request.body?.sidecars ? { sidecars: request.body.sidecars } : undefined;
                const apps = await AppResolver.getInstance().installApp(request.params.id, request.User, options);
                reply.status(200).send(apps);
            } catch (e) {
                // An app's refusal (not reviewed yet, a checksum that no longer matches, the app
                // unreachable) is an answer with a reason the install wizard shows, not a 500.
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/update/review',
        schema: {
            description: 'What a pending update would apply — describes the new package, not the running app, and arms the consent for installing it',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const update = await AppResolver.getInstance().getUpdateInfos(request.params.id, request.User);
                reply.status(200).send(update);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/apps/:id/update',
        schema: {
            description: 'Apply the reviewed update: configuration, the migrations between the installed and the new version, permissions, and the container swap',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().updateApp(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route({
        method: 'GET',
        url: '/api/apps/updates',
        schema: {
            description: 'Pending updates across all installed apps — read-only, the list badge\'s feed; discovery itself is the hourly sweep or the manual check',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().getPendingUpdates(request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/apps/:id/uninstall',
        schema: {
            description: 'Uninstall the app: container, credentials, user, role and api keys go; configuration, migrations and data stay. The record remains for a reinstall.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().uninstallService(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/ports',
        schema: {
            description: 'What the app asks to have reachable from outside (its manifest ingress) and what this host publishes for it today',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().getPorts(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string }; Body: { prefix: string | null } }>({
        method: 'PUT',
        url: '/api/apps/:id/public-api',
        schema: {
            description: 'Move the app\'s public api (granted in its install or update review) to another prefix, or take it away with null.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
            body: {
                type: 'object',
                properties: {
                    prefix: { type: ['string', 'null'] },
                },
                required: ['prefix'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().setPublicApiPrefix(request.params.id, request.body.prefix, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string }; Body: { ports: Array<IAppPublishedPort> } }>({
        method: 'PUT',
        url: '/api/apps/:id/ports',
        schema: {
            description: 'Publish (or stop publishing) the app\'s ports on the docker host. Takes effect when the container is next created — redeploy to apply.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
            body: {
                type: 'object',
                properties: {
                    ports: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                container: { type: 'number' },
                                host: { type: 'number' },
                                bindAddress: { type: 'string' },
                                protocol: { type: 'string', enum: ['tcp', 'udp'] },
                                // The sidecar the port belongs to; absent means the app container.
                                sidecar: { type: 'string' },
                            },
                            required: ['container', 'host'],
                            additionalProperties: false,
                        },
                    },
                },
                required: ['ports'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().setPorts(request.params.id, request.body.ports, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string }; Body: { sidecars: Record<string, boolean> } }>({
        method: 'PUT',
        url: '/api/apps/:id/sidecars',
        schema: {
            description: 'Choose which optional sidecars run on this installation. Takes effect when the container is next created — redeploy to apply.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
            body: {
                type: 'object',
                properties: {
                    sidecars: {
                        type: 'object',
                        additionalProperties: { type: 'boolean' },
                    },
                },
                required: ['sidecars'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().setSidecarChoices(request.params.id, request.body.sidecars, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'DELETE',
        url: '/api/apps/:id',
        schema: {
            description: 'Remove a not-installed app from the list — an installed one has to be uninstalled first',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().removeService(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/apps/:id/redeploy',
        schema: {
            description: 'Recreate the managed container from the image as it is on this host — the developer loop for a rebuild under the same version',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().redeployService(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/apps/:id/reapply-configuration',
        schema: {
            description: 'Re-apply the delivered configuration under the consent on record — drift repair, refused when the package changed',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().reapplyConfiguration(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/update',
        schema: {
            description: 'Whether a newer version is waiting to be installed — read-only, unlike the update review, which records the operator\'s consent',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const pending = await AppResolver.getInstance().getPendingUpdate(request.params.id, request.User);
                // Always 200: "nothing pending" is the normal answer, not a failure, and a polling
                // card should not have to tell a 404 from an app that disappeared.
                reply.status(200).send(pending);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/apps/:id/update/check',
        schema: {
            description: 'Fetch the app image again and report whether it brings a newer version. Nothing is started.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const pending = await AppResolver.getInstance().checkForUpdate(request.params.id, request.User);
                reply.status(200).send(pending);
            } catch (e) {
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });


    fastify.route<{ Params: { id: string; taskName: string } }>({
        method: 'GET',
        url: '/api/apps/:id/task/:taskName',
        schema: {
            description: 'Get status of a task',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    taskName: { type: 'string' },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            try {
                const apps = await AppResolver.getInstance().getTaskStatus(request.params.id, request.params.taskName, request.User);
                reply.status(200).send(apps);
            } catch (e) {
                if (e instanceof AppError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });


    fastify.route<{ Params: { id: string; taskName: string } }>({
        method: 'POST',
        url: '/api/apps/:id/task/:taskName',
        schema: {
            description: 'Get status of a task',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    taskName: { type: 'string' },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            try {
                const apps = await AppResolver.getInstance().startTask(request.params.id, request.params.taskName, request.User);
                reply.status(200).send(apps);
            } catch (e) {
                if (e instanceof AppError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/container',
        schema: {
            description: 'Live docker container state of a managed app (for periodic polling)',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const state = await AppResolver.getInstance().getContainerState(request.params.id, request.User);
            reply.status(200).send(state);
        },
    });

    fastify.route<{ Params: { id: string }; Querystring: { tail?: number; since?: string; container?: 'app' } }>({
        method: 'GET',
        url: '/api/apps/:id/logs',
        schema: {
            description: 'The container log of a managed app, oldest line first, as `{ data, length }` of `IAppLogLine`. `tail` is kept between 1 and 5000 (200 when not sent). `since` is the time of the last line the client has. That line comes again and the client drops it. Only the app container can be read for now. Needs the right App logs.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
            querystring: {
                type: 'object',
                properties: {
                    tail: { type: 'integer' },
                    since: { type: 'string' },
                    container: { type: 'string', enum: ['app'] },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const { tail, since } = request.query;
            try {
                const logs = await AppResolver.getInstance().getLogs(
                    request.params.id,
                    since === undefined ? { tail: clampLogTail(tail) } : { tail: clampLogTail(tail), since },
                    request.User,
                );
                reply.header('cache-control', 'no-store');
                reply.status(200).send(logs);
            } catch (e) {
                // An app without a container, a since that is no time, a log that cannot be read.
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/docs',
        schema: {
            description: 'The readme, the documentation and the release note of the running version of an app',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const docs = await AppResolver.getInstance().getDocs(request.params.id, request.User);
                reply.status(200).send(docs);
            } catch (e) {
                // A declared readme or docs folder that is missing: the page shows the reason.
                if (e instanceof AppError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/apps/:id/health',
        schema: {
            description: 'On-demand liveness probe of a registered app',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            // checkHealth never throws on a dead app — it returns
            // {online:false,...}. So this always answers 200 with the
            // structured status; the UI decides how to render offline.
            const status = await AppResolver.getInstance().checkHealth(request.params.id, request.User);
            reply.status(200).send(status);
        },
    });


    fastify.route<{ Body: { image: string; name?: string; pullSource?: string } }>({
        method: 'POST',
        url: '/api/apps/managed',
        schema: {
            description: 'Add a core-managed app: pull its image and run the container. Only the image reference is required — the app reports its own name/version via self-registration, and the container alias is derived from the image.',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            body: {
                type: 'object',
                properties: {
                    image: { type: 'string' },
                    name: { type: 'string' },
                    pullSource: { type: 'string' },
                },
                required: ['image'],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().addManagedApp(request.body, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    e.statusCode = e.status === 'badData' ? 400 : 503;
                    throw e;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { provisioningId: string } }>({
        method: 'GET',
        url: '/api/apps/managed/:provisioningId/status',
        schema: {
            description: 'Provisioning progress of a managed-app add: ordered steps (pull/run/register) + logs',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    provisioningId: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const provisioning = await AppResolver.getInstance().getProvisioning(request.params.provisioningId, request.User);
            if (!provisioning) {
                reply.status(404).send({ message: 'Unknown provisioning' });
                return;
            }
            reply.status(200).send(provisioning);
        },
    });

    fastify.route<{ Params: { provisioningId: string } }>({
        method: 'DELETE',
        url: '/api/apps/managed/:provisioningId',
        schema: {
            description: 'Remove a managed provisioning\'s container (cleanup after a failed or timed-out add)',
            tags: ['apps'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
            params: {
                type: 'object',
                properties: {
                    provisioningId: { type: 'string' },
                },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            try {
                const result = await AppResolver.getInstance().removeProvisioning(request.params.provisioningId, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof AppError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });

    // Container lifecycle for core-managed apps — same shape, one handler per action.
    const lifecycleActions = ['start', 'stop', 'restart'] as const;
    for (const action of lifecycleActions) {
        fastify.route<{ Params: { id: string } }>({
            method: 'POST',
            url: `/api/apps/:id/${action}`,
            schema: {
                description: `${action[0].toUpperCase()}${action.slice(1)} a managed app container`,
                tags: ['apps'],
                response: 200,
                security: [
                    {
                        Authorization: [],
                    },
                ],
                params: {
                    type: 'object',
                    properties: {
                        id: { type: 'string' },
                    },
                    additionalProperties: false,
                },
            },
            handler: async function (request, reply) {
                try {
                    const resolver = AppResolver.getInstance();
                    const id = request.params.id;
                    const app =
                        action === 'start' ? await resolver.startService(id, request.User)
                        : action === 'stop' ? await resolver.stopService(id, request.User)
                        : await resolver.restartService(id, request.User);
                    reply.status(200).send(app);
                } catch (e) {
                    if (e instanceof AppError) {
                        e.statusCode = e.status === 'badData' ? 400 : 503;
                        throw e;
                    }
                    throw e;
                }
            },
        });
    }

    fastify.route({
        method: 'GET',
        url: '/api/apps/schema',
        schema: {
            tags: ['apps'],
            description: 'Get app schema',
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const bundles = await AppResolver.getInstance().getAppSchema(request.User);
            reply.status(200).send(bundles);
        }
    });
}
