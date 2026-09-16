import type { FastifyInstance } from "fastify";
import type { PricingClient } from "../pricing/loadContext.js";
import { resolveForRequest } from "../pricing/resolvePriceNode.js";
import type { ResolveRequest } from "../pricing/types.js";

/**
 * The widget's dry run: the same resolution the workflow node performs, for a saved position
 * (`positionHid`) or an unsaved one (`position`), with the user's choice applied. Nothing is
 * written — the widget puts the returned documents into the form.
 *
 * Reached through the core at `POST /apps/ordermanagement-herp-app/api/price/resolve`,
 * authenticated as the current user by the core's app proxy.
 */
export function registerPriceRoutes(fastify: FastifyInstance, client: PricingClient): void {
    fastify.post<{ Body: ResolveRequest }>("/api/price/resolve", async (request, reply) => {
        const body = request.body ?? {};
        if (!body.positionHid && !body.position) {
            return reply.code(400).send({ error: "positionHid or position is required" });
        }
        const result = await resolveForRequest(client, body);
        return reply.send(result);
    });
}
