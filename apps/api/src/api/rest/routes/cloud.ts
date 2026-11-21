import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ICloudConnectClaimRequest, ICloudConnectTunnelRequest } from 'herp-types';
import CloudResolver from '../../../resolvers/CloudResolver.js';
import { CloudConnectError } from '../../../system/cloud/cloudErrors.js';

/**
 * @file The REST surface of Cloud Connect for the System card: GET status and entitlements, POST and
 * DELETE claim (pair, disconnect), POST reconnect. Registered only while Cloud Connect is switched on;
 * every route goes through CloudResolver.
 */

/** Answers a refused Cloud Connect action with its status, `Retry-After` where it has one, and its code. */
function replyCloudError(reply: FastifyReply, error: CloudConnectError): void {
    if (error.retryAfterSeconds !== undefined) {
        reply.header('retry-after', String(error.retryAfterSeconds));
    }
    reply.status(error.statusCode).send(error.toBody());
}

/** Runs a route's work and answers a `CloudConnectError` itself; everything else goes to the error handler. */
async function answer(reply: FastifyReply, work: () => Promise<unknown>): Promise<void> {
    try {
        reply.status(200).send(await work());
    } catch (e) {
        if (e instanceof CloudConnectError) {
            replyCloudError(reply, e);
            return;
        }
        throw e;
    }
}

const security = [{ Authorization: [] }];

/**
 * Cloud Connect — `/api/cloud/*`, the System card's routes. Registered only while `cloud.enabled`
 * is on; off, they do not exist. Every route only calls CloudResolver, which checks the permissions.
 * Refusals answer `ICloudConnectErrorBody` with `readableOnUi: false`: the card shows them in place.
 */
export function routeCloud(fastify: FastifyInstance) {
    fastify.route({
        method: 'GET',
        url: '/api/cloud/status',
        schema: {
            description: 'The herp Cloud connection: identity, pairing, entitlement and tunnel',
            tags: ['cloud'],
            response: 200,
            security,
        },
        handler: async function (request, reply) {
            await answer(reply, () => CloudResolver.getInstance().getStatus(request.User));
        },
    });

    fastify.route({
        method: 'GET',
        url: '/api/cloud/entitlements',
        schema: {
            description: 'What herp Cloud grants this instance, verified against the built-in anchor',
            tags: ['cloud'],
            response: 200,
            security,
        },
        handler: async function (request, reply) {
            await answer(reply, () => CloudResolver.getInstance().getEntitlement(request.User));
        },
    });

    fastify.route<{ Body: ICloudConnectClaimRequest }>({
        method: 'POST',
        url: '/api/cloud/claim',
        schema: {
            description: 'Pair this instance with herp Cloud using a pairing code from the console',
            tags: ['cloud'],
            body: {
                type: 'object',
                required: ['code', 'label'],
                properties: {
                    // Generous bounds against oversized input; the resolver checks the real limits
                    // after trimming.
                    code: { type: 'string', maxLength: 256 },
                    label: { type: 'string', maxLength: 512 },
                },
                additionalProperties: false,
            },
            response: 200,
            security,
        },
        handler: async function (request, reply) {
            await answer(reply, () => CloudResolver.getInstance().claim(request.User, request.body));
        },
    });

    fastify.route({
        method: 'DELETE',
        url: '/api/cloud/claim',
        schema: {
            description: 'Disconnect this instance from herp Cloud; with the instance key missing, forget the pairing locally',
            tags: ['cloud'],
            response: 200,
            security,
        },
        handler: async function (request, reply) {
            await answer(reply, () => CloudResolver.getInstance().disconnect(request.User));
        },
    });

    fastify.route<{ Body: ICloudConnectTunnelRequest }>({
        method: 'PUT',
        url: '/api/cloud/tunnel',
        schema: {
            description: 'Switch the herp Cloud tunnel on or off; off, nothing of this instance is reachable from outside',
            tags: ['cloud'],
            body: {
                type: 'object',
                required: ['enabled'],
                properties: {
                    enabled: { type: 'boolean' },
                },
                additionalProperties: false,
            },
            response: 200,
            security,
        },
        handler: async function (request, reply) {
            await answer(reply, () => CloudResolver.getInstance().setTunnel(request.User, request.body));
        },
    });

    fastify.route({
        method: 'POST',
        url: '/api/cloud/reconnect',
        schema: {
            description: 'Reconnect to herp Cloud now instead of waiting',
            tags: ['cloud'],
            response: 200,
            security,
        },
        handler: async function (request, reply) {
            await answer(reply, () => CloudResolver.getInstance().reconnect(request.User));
        },
    });
}
