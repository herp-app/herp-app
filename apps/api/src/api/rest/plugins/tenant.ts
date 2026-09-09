import type { FastifyInstance } from "fastify";
import ContentService from "../../../system/content/ContentService.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import FilterService from "../../../system/filters/FilterService.js";
import { timed } from "../../../system/utils/requestTiming.js";

declare module "fastify" {
    interface FastifyRequest {
        /** Resolved tenant id for this request. Either taken from the X-Tenant header
         *  or, when missing, the default (oldest) tenant. Undefined if no tenant exists yet
         *  (pre-install) — content routes that depend on it should reject in that case. */
        tenant?: string;
    }
}

const TENANT_BUNDLE = "system";
const TENANT_ENTITY = "tenants";

/** Cached default tenant id. Populated on first need and refreshed when the cached
 *  id is no longer present (e.g. after a wipe + re-install). */
let cachedDefaultTenantId: string | undefined;

async function getDefaultTenantId(): Promise<string | undefined> {
    if (cachedDefaultTenantId) {
        // verify it still exists; otherwise drop and re-resolve
        try {
            const schema = ContentService.getInstance().getContentSchemaByName(TENANT_BUNDLE, TENANT_ENTITY);
            const filter = FilterService.getInstance().getFilterSchema(schema).build({fields: {_hid: {$eq: cachedDefaultTenantId}}});
            const count = await MongoAdapter.getInstance().countDocuments(`${TENANT_BUNDLE}__${TENANT_ENTITY}`, schema, filter);
            if (count > 0) return cachedDefaultTenantId;
            cachedDefaultTenantId = undefined;
        } catch {
            cachedDefaultTenantId = undefined;
        }
    }

    const schema = ContentService.getInstance().getContentSchemaByName(TENANT_BUNDLE, TENANT_ENTITY);
    const docs = await MongoAdapter.getInstance().findDocuments(
        `${TENANT_BUNDLE}__${TENANT_ENTITY}`,
        schema,
        { sort: { createdAt: 1 }, limit: 1 },
    );
    if (docs.length === 0) return undefined;
    cachedDefaultTenantId = docs[0]._hid?.toString();
    return cachedDefaultTenantId;
}

export function pluginTenant(fastify: FastifyInstance) {
    fastify.addHook("onRequest", async (request) => {
        const headerValue = request.headers["x-tenant"];
        const tenantFromHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;

        if (tenantFromHeader && typeof tenantFromHeader === "string" && tenantFromHeader.trim() !== "") {
            request.tenant = tenantFromHeader.trim();
            return;
        }

        // No header → fall back to the default (first/oldest) tenant.
        request.tenant = await timed("tenant", () => getDefaultTenantId());
    });
}
