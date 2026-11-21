import type { FastifyInstance, FastifyReply } from "fastify";
import CloudResolver from "../../../resolvers/CloudResolver.js";
import CloudEnvelopeGuard, { CLOUD_ENVELOPE_HEADER } from "../../../system/cloud/tunnel/envelopeGuard.js";
import type { ICloudEnvelopeContext } from "../../../system/cloud/tunnel/envelopeGuard.js";
import { isCloudTunnelAppRoute, isCloudTunnelRoute } from "../../../system/cloud/tunnel/tunnelRoutes.js";
import { CloudTunnelError } from "../../../system/cloud/tunnel/tunnelErrors.js";

/**
 * @file The REST stack's side of the tunnel: root-level hooks that recognise a request the tunnel
 * injected and hold it to the tunnel's rules after routing — an allowlisted route, the bridged api-key
 * signature only, a caller with `cloudAccess` who is neither an administrator nor an identity manager,
 * and no writes on identity records. Registered only while Cloud Connect is switched on.
 */

declare module "fastify" {
    interface FastifyRequest {
        /** Set on a request the herp Cloud tunnel injected; undefined on every other request. */
        cloudEnvelope?: ICloudEnvelopeContext;
    }
}

/**
 * Answers a tunnelled request with a refusal of the tunnel's own, which the relay passes on as it
 * is; the envelope's audit line names it.
 */
function refuse(reply: FastifyReply, error: CloudTunnelError, context?: ICloudEnvelopeContext): void {
    if (context) {
        context.refusal = error.code;
    }
    reply.code(error.status).headers(error.headers()).send(error.toBody());
}

/**
 * The envelope guard: what keeps a request the herp Cloud tunnel injected (system/cloud/tunnel) to
 * the routes and callers the tunnel is for, whatever the envelope handler checked before.
 *
 * Root-level hooks, added before every other plugin, so they reach every route and child context
 * (the app proxy, the static UI, the dev proxy, swagger) and run before authentication:
 * - `onRequest` reads and strips the envelope mark (`CloudEnvelopeGuard`), failing closed: a request
 *   with a mark that is not an open envelope's, or from the tunnel's address without one, is refused.
 *   For a tunnelled request it checks the route Fastify actually chose against the allowlist
 *   (`isCloudTunnelRoute`), which also refuses the not-found handler's page, or, for an envelope a
 *   public app prefix routed, that it reached exactly that app's api proxy (`isCloudTunnelAppRoute`); asks CloudResolver
 *   whether the tunnel may act on the records the route names (writes on users, roles, tenants, api
 *   keys and device sessions it may not), and requires the bridged api-key signature, so neither a
 *   session token nor a cookie can authenticate it.
 * - `preParsing`, once authentication has passed and before a body is read, asks CloudResolver
 *   whether this caller may go on: a key with `cloudAccess`, and neither an administrator nor an
 *   identity manager.
 *
 * Registered only while Cloud Connect is switched on.
 */
export function pluginCloudEnvelope(fastify: FastifyInstance): void {
    const guard = CloudEnvelopeGuard.getInstance();
    fastify.decorateRequest("cloudEnvelope", null);

    fastify.addHook("onRequest", (request, reply, done) => {
        const admission = guard.admit(request.headers[CLOUD_ENVELOPE_HEADER], request.socket?.remoteAddress);
        delete request.headers[CLOUD_ENVELOPE_HEADER];
        if (admission.kind === "local") {
            return done();
        }
        if (admission.kind === "refused") {
            return refuse(reply, new CloudTunnelError("path-not-allowed", "This path is not reachable through herp Cloud."));
        }
        // An envelope a public prefix routed to an app reaches that app's api proxy and nothing else;
        // every other envelope reaches the listed core routes only.
        const app = admission.context.app;
        const routeAllowed = app !== undefined
            ? isCloudTunnelAppRoute(request.routeOptions.url, request.params, app)
            : isCloudTunnelRoute(request.method, request.routeOptions.url);
        if (!routeAllowed) {
            return refuse(reply, new CloudTunnelError("path-not-allowed", "This path is not reachable through herp Cloud."), admission.context);
        }
        try {
            CloudResolver.getInstance().assertTunnelTarget(request.method, request.params);
        } catch (error) {
            if (error instanceof CloudTunnelError) {
                return refuse(reply, error, admission.context);
            }
            return done(error as Error);
        }
        if (!(request.headers.authorization ?? "").startsWith("Signature ")) {
            return refuse(reply, new CloudTunnelError("bearer-invalid", "A request through herp Cloud authenticates with an api key only."), admission.context);
        }
        request.cloudEnvelope = admission.context;
        done();
    });

    fastify.addHook("preParsing", async (request, reply, payload) => {
        const context = request.cloudEnvelope;
        if (!context) {
            return payload;
        }
        try {
            await CloudResolver.getInstance().assertTunnelCaller(request.User, context.keyId);
        } catch (error) {
            if (error instanceof CloudTunnelError) {
                refuse(reply, error, context);
                return payload;
            }
            throw error;
        }
        context.userHid = request.User._hid.toString();
        return payload;
    });
}
