import type { FastifyInstance } from "fastify";
import type { PricingClient } from "../pricing/loadContext.js";
import { providerStates } from "../pricing/providedPrices.js";
import { resolveForRequest, type ProviderRankingSource } from "../pricing/resolvePriceNode.js";
import type { ResolveRequest } from "../pricing/types.js";

/**
 * @file The routes of the price widgets, reached through the core's app proxy as
 * `/apps/ordermanagement-herp-app/api/price/…`: the dry run of a resolution and the state of the
 * provider apps the widgets show entries of.
 */

/**
 * `POST /api/price/resolve` is the widget's dry run: the same resolution the workflow node
 * performs, for a saved position (`positionHid`) or an unsaved one (`position`), with the user's
 * choice applied. Nothing is written — the widget puts the returned documents into the form.
 *
 * `POST /api/price/providers` with `{ providers: [app hids] }` answers for each of these apps
 * whether it is installed, its label and its place in the provider order. The widgets name only
 * the providers of the entries they show.
 */
export function registerPriceRoutes(fastify: FastifyInstance, client: PricingClient, providers?: ProviderRankingSource): void {
    fastify.post<{ Body: ResolveRequest }>("/api/price/resolve", async (request, reply) => {
        const body = request.body ?? {};
        if (!body.positionHid && !body.position) {
            return reply.code(400).send({ error: "positionHid or position is required" });
        }
        const result = await resolveForRequest(client, body, new Date(), providers);
        return reply.send(result);
    });

    fastify.post<{ Body: { providers?: unknown } }>("/api/price/providers", async (request, reply) => {
        return reply.send(providerStates(request.body?.providers, await providers?.ranking()));
    });
}
