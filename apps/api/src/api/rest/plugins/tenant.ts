import type { FastifyInstance } from "fastify";
import TenantResolver from "../../../resolvers/TenantResolver.js";
import { timed } from "../../../system/utils/requestTiming.js";

declare module "fastify" {
    interface FastifyRequest {
        /** Resolved tenant id for this request. Either taken from the X-Tenant header
         *  or, when missing, the default (oldest) tenant. Undefined if no tenant exists yet
         *  (pre-install) — content routes that depend on it should reject in that case. */
        tenant?: string;
    }
}

/**
 * @file The tenant plugin: puts the tenant a request works in on `request.tenant`. The X-Tenant
 * header wins as given (trimmed), unchecked. Without it the default tenant applies, which the
 * TenantResolver gives from the cache of the TenantService.
 */

export function pluginTenant(fastify: FastifyInstance) {
    fastify.addHook("onRequest", async (request) => {
        const headerValue = request.headers["x-tenant"];
        const tenantFromHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;

        if (tenantFromHeader && typeof tenantFromHeader === "string" && tenantFromHeader.trim() !== "") {
            request.tenant = tenantFromHeader.trim();
            return;
        }

        // No header → fall back to the default (first/oldest) tenant.
        request.tenant = await timed("tenant", () => TenantResolver.getInstance().getDefaultTenantId());
    });
}
