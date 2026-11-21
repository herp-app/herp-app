import type { FastifyInstance } from "fastify";
import ContentService from "../../../system/content/ContentService.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import EventLogService from "../../../system/eventLogs/EventLogService.js";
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

/**
 * Cached default tenant id. Resolved on first need and held until a tenant is
 * written — the content bus announces create/update/delete of `system/tenants`
 * — or the install flow creates the initial tenant (`resetDefaultTenantCache`).
 *
 * It used to re-verify itself with a `countDocuments` on EVERY request without
 * an `X-Tenant` header, which put a database round-trip in front of each
 * handler for a value that changes only when a tenant is written.
 */
let cachedDefaultTenantId: string | undefined;
let invalidationRegistered = false;

/** Drops the cached default tenant so the next request resolves it again. */
export function resetDefaultTenantCache(): void {
    cachedDefaultTenantId = undefined;
}

function registerInvalidation(): void {
    if (invalidationRegistered) { return; }
    invalidationRegistered = true;
    EventLogService.getInstance().on(["content", TENANT_BUNDLE, TENANT_ENTITY], ["create", "update", "delete"], () => {
        resetDefaultTenantCache();
    });
}

async function getDefaultTenantId(): Promise<string | undefined> {
    if (cachedDefaultTenantId) {
        return cachedDefaultTenantId;
    }

    const schema = ContentService.getInstance().getContentSchemaByName(TENANT_BUNDLE, TENANT_ENTITY);
    const docs = await MongoAdapter.getInstance().findDocuments(
        `${TENANT_BUNDLE}__${TENANT_ENTITY}`,
        schema,
        { sort: { createdAt: 1 }, limit: 1 },
    );
    if (docs.length === 0) { return undefined; }
    cachedDefaultTenantId = docs[0]._hid?.toString();
    return cachedDefaultTenantId;
}

export function pluginTenant(fastify: FastifyInstance) {
    registerInvalidation();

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
