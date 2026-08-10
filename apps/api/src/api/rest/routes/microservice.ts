import type { FastifyInstance, FastifyReply } from 'fastify';
import type { IMicroservice } from '../../../system/microservices/Microservice.js';
import MicroserviceResolver from '../../../resolvers/MicroserviceResolver.js';
import { buildQueryParameters } from '../../../system/utils/query/QueryUtils.js';
import ServiceError from '../../../system/microservices/ServiceError.js';
import MicroserviceService from '../../../system/microservices/MicroserviceService.js';
import UserService from '../../../system/user/UserService.js';

/**
 * Answer a ServiceError with the status its cause deserves.
 *
 * A reachability problem is the server's (503); everything else is a condition of the request — no
 * newer version, not reviewed, review gone stale. Both go out with `readableOnUi: false` because the
 * update card renders the reason in place, the way the installation card does.
 */
export function replyServiceError(reply: FastifyReply, error: ServiceError): void {
    const unreachable = ['noConnection', 'runtimeUnavailable', 'runtimeError'].includes(error.status);
    reply.status(unreachable ? 503 : 400).send({ message: error.message, readableOnUi: false });
}

export function routeMicroservices(fastify: FastifyInstance) {
    fastify.route<{Querystring: {limit: number, skip: number, sort: string, filter: string }}>({
        method: 'GET',
        url: '/api/services',
        schema: {
            description: 'Get a list of all services',
            tags: ['microservices'],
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
            });
            const microservices = await MicroserviceResolver.getInstance().getMicroservices({
                user: request.User,
                ...queryParams,   
            });
            reply.status(200).send({
                data: microservices.data,
                length: microservices.length,
                limit: queryParams.limit,
                skip: queryParams.skip,
            });
        },
    });
   
    fastify.route<{Params: { id: string; }}>({
        method: 'GET',
        url: '/api/services/:id',
        schema: {
            description: 'Get a list of all services',
            tags: ['microservices'],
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
            const service = await MicroserviceResolver.getInstance().getServiceById(request.params.id, request.User);
            reply.status(200).send(service);
        },
    });

    fastify.route({
        method: 'POST',
        url: '/api/services/register',
        schema: {
            description: 'Registers a new microservice',
            tags: ['microservices'],
            response: 200,
        },
        handler: async function (request, reply) {
            const microservices = await MicroserviceResolver.getInstance().registerMicroservice({...request.body as IMicroservice, type: "microservice"}, request.User);
            reply.status(200).send(microservices);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/services/install/:id',
        schema: {
            description: 'Check installation for a microservice',
            tags: ['microservices'],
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
                const microservices = await MicroserviceResolver.getInstance().getInstallInfos(request.params.id, request.User);
                reply.status(200).send(microservices);
            } catch (e) {
                if (e instanceof ServiceError) {
                    // The service is unreachable — an expected condition the install card handles
                    // inline. 503 (service unavailable) with readableOnUi:false: the client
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
        url: "/api/services/:serviceName/embedded-token",
        schema: {
        description: "Mint a short-lived embedded access token for a specific service",
        tags: ["services"],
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
                // Validate refresh token from cookie
                // @ts-ignore - fastify-jwt supports this option
                await request.jwtVerify({ onlyCookie: true });

                const serviceNameRaw = (request.params as any)?.serviceName as string;
                const safeName = serviceNameRaw?.replace(/\./g, "-");

                // Ensure service exists (registry)
                const microservices = MicroserviceService.getInstance().getMicroservices();
                const service = microservices.data.find((s: any) => s.name === serviceNameRaw || s.name.replace(/\./g, "-") === safeName);
                if (!service) {
                    return reply.status(404).send({ error: "unknown service" });
                }

                // Load user (refresh token subject)
                const userId = (request.user as any)?.id;
                const user = await UserService.getInstance().getUserById(userId);

                // Minimal now: service-bound token, very short TTL.
                const EMBEDDED_TTL_SECONDS = 120; // 2 minutes

                // Sign embedded access token using fastify-jwt (same secret)
                const token = fastify.jwt.sign(
                    {
                        id: user.id.toString(),
                        access: true,
                        embedded: true,
                        sid: safeName, // must match /services/<sid>/api/*
                    },
                    { expiresIn: EMBEDDED_TTL_SECONDS }
                );

                return reply.status(200).send({ token, expiresIn: EMBEDDED_TTL_SECONDS });
            } catch (err) {
                return reply.status(401).send({ error: "no valid refresh token" });
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/services/install/:id',
        schema: {
            description: 'Install a microservice',
            tags: ['microservices'],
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
            const microservices = await MicroserviceResolver.getInstance().installMicroservice(request.params.id, request.User);
            reply.status(200).send(microservices);
        },
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/services/:id/update/review',
        schema: {
            description: 'What a pending update would apply — describes the new package, not the running service, and arms the consent for installing it',
            tags: ['microservices'],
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
                const update = await MicroserviceResolver.getInstance().getUpdateInfos(request.params.id, request.User);
                reply.status(200).send(update);
            } catch (e) {
                if (e instanceof ServiceError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/services/:id/update',
        schema: {
            description: 'Apply the reviewed update: configuration, the migrations between the installed and the new version, permissions, and the container swap',
            tags: ['microservices'],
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
                const result = await MicroserviceResolver.getInstance().updateMicroservice(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof ServiceError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route({
        method: 'GET',
        url: '/api/services/updates',
        schema: {
            description: 'Pending updates across all installed services — read-only, the list badge\'s feed; discovery itself is the hourly sweep or the manual check',
            tags: ['microservices'],
            response: 200,
            security: [
                {
                    Authorization: [],
                },
            ],
        },
        handler: async function (request, reply) {
            try {
                const result = await MicroserviceResolver.getInstance().getPendingUpdates(request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof ServiceError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/services/:id/uninstall',
        schema: {
            description: 'Uninstall the service: container, credentials, user, role and api keys go; configuration, migrations and data stay. The record remains for a reinstall.',
            tags: ['microservices'],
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
                const result = await MicroserviceResolver.getInstance().uninstallService(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof ServiceError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'DELETE',
        url: '/api/services/:id',
        schema: {
            description: 'Remove a not-installed service from the list — an installed one has to be uninstalled first',
            tags: ['microservices'],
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
                const result = await MicroserviceResolver.getInstance().removeService(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof ServiceError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/services/:id/redeploy',
        schema: {
            description: 'Recreate the managed container from the image as it is on this host — the developer loop for a rebuild under the same version',
            tags: ['microservices'],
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
                const result = await MicroserviceResolver.getInstance().redeployService(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof ServiceError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/services/:id/reapply-configuration',
        schema: {
            description: 'Re-apply the delivered configuration under the consent on record — drift repair, refused when the package changed',
            tags: ['microservices'],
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
                const result = await MicroserviceResolver.getInstance().reapplyConfiguration(request.params.id, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof ServiceError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/services/:id/update',
        schema: {
            description: 'Whether a newer version is waiting to be installed — read-only, unlike the update review, which records the operator\'s consent',
            tags: ['microservices'],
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
                const pending = await MicroserviceResolver.getInstance().getPendingUpdate(request.params.id, request.User);
                // Always 200: "nothing pending" is the normal answer, not a failure, and a polling
                // card should not have to tell a 404 from a service that disappeared.
                reply.status(200).send(pending);
            } catch (e) {
                if (e instanceof ServiceError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'POST',
        url: '/api/services/:id/update/check',
        schema: {
            description: 'Fetch the service image again and report whether it brings a newer version. Nothing is started.',
            tags: ['microservices'],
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
                const pending = await MicroserviceResolver.getInstance().checkForUpdate(request.params.id, request.User);
                reply.status(200).send(pending);
            } catch (e) {
                if (e instanceof ServiceError) {
                    replyServiceError(reply, e);
                    return;
                }
                throw e;
            }
        },
    });


    fastify.route<{ Params: { id: string; taskName: string } }>({
        method: 'GET',
        url: '/api/services/:id/task/:taskName',
        schema: {
            description: 'Get status of a task',
            tags: ['microservices'],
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
                const microservices = await MicroserviceResolver.getInstance().getTaskStatus(request.params.id, request.params.taskName, request.User);
                reply.status(200).send(microservices);
            } catch (e) {
                if (e instanceof ServiceError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });


    fastify.route<{ Params: { id: string; taskName: string } }>({
        method: 'POST',
        url: '/api/services/:id/task/:taskName',
        schema: {
            description: 'Get status of a task',
            tags: ['microservices'],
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
                const microservices = await MicroserviceResolver.getInstance().startTask(request.params.id, request.params.taskName, request.User);
                reply.status(200).send(microservices);
            } catch (e) {
                if (e instanceof ServiceError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/services/:id/container',
        schema: {
            description: 'Live docker container state of a managed service (for periodic polling)',
            tags: ['microservices'],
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
            const state = await MicroserviceResolver.getInstance().getContainerState(request.params.id, request.User);
            reply.status(200).send(state);
        },
    });

    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/services/:id/health',
        schema: {
            description: 'On-demand liveness probe of a registered microservice',
            tags: ['microservices'],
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
            // checkHealth never throws on a dead service — it returns
            // {online:false,...}. So this always answers 200 with the
            // structured status; the UI decides how to render offline.
            const status = await MicroserviceResolver.getInstance().checkHealth(request.params.id, request.User);
            reply.status(200).send(status);
        },
    });


    fastify.route<{ Body: { image: string; name?: string; pullSource?: string } }>({
        method: 'POST',
        url: '/api/services/managed',
        schema: {
            description: 'Add a core-managed service: pull its image and run the container. Only the image reference is required — the service reports its own name/version via self-registration, and the container alias is derived from the image.',
            tags: ['microservices'],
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
                const result = await MicroserviceResolver.getInstance().addManagedService(request.body, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof ServiceError) {
                    e.statusCode = e.status === 'badData' ? 400 : 503;
                    throw e;
                }
                throw e;
            }
        },
    });

    fastify.route<{ Params: { provisioningId: string } }>({
        method: 'GET',
        url: '/api/services/managed/:provisioningId/status',
        schema: {
            description: 'Provisioning progress of a managed-service add: ordered steps (pull/run/register) + logs',
            tags: ['microservices'],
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
            const provisioning = await MicroserviceResolver.getInstance().getProvisioning(request.params.provisioningId, request.User);
            if (!provisioning) {
                reply.status(404).send({ message: 'Unknown provisioning' });
                return;
            }
            reply.status(200).send(provisioning);
        },
    });

    fastify.route<{ Params: { provisioningId: string } }>({
        method: 'DELETE',
        url: '/api/services/managed/:provisioningId',
        schema: {
            description: 'Remove a managed provisioning\'s container (cleanup after a failed or timed-out add)',
            tags: ['microservices'],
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
                const result = await MicroserviceResolver.getInstance().removeProvisioning(request.params.provisioningId, request.User);
                reply.status(200).send(result);
            } catch (e) {
                if (e instanceof ServiceError) {
                    e.statusCode = 503;
                    throw e;
                }
                throw e;
            }
        },
    });

    // Container lifecycle for core-managed services — same shape, one handler per action.
    const lifecycleActions = ['start', 'stop', 'restart'] as const;
    for (const action of lifecycleActions) {
        fastify.route<{ Params: { id: string } }>({
            method: 'POST',
            url: `/api/services/:id/${action}`,
            schema: {
                description: `${action[0].toUpperCase()}${action.slice(1)} a managed service container`,
                tags: ['microservices'],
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
                    const resolver = MicroserviceResolver.getInstance();
                    const id = request.params.id;
                    const service =
                        action === 'start' ? await resolver.startService(id, request.User)
                        : action === 'stop' ? await resolver.stopService(id, request.User)
                        : await resolver.restartService(id, request.User);
                    reply.status(200).send(service);
                } catch (e) {
                    if (e instanceof ServiceError) {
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
        url: '/api/services/schema',
        schema: {
            tags: ['microservices'],
            description: 'Get microservice schema',
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        handler: async function (request, reply) {
            const bundles = await MicroserviceResolver.getInstance().getMicroserviceSchema(request.User);
            reply.status(200).send(bundles);
        }
    });
}
