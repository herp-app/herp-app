import TenantService from "../system/tenants/TenantService.js";

/**
 * @file Provider of the tenants for src/api: the request tenant as `/api/users/info` names it (its
 * hid and its time zone), the default tenant for the tenant plugin, and the cache reset for the
 * install. The caller gets the tenant without a read right on tenants, so the web knows the tenant
 * zone for every role. It hands out nothing else of the tenant record. The reads go through the
 * cache of the TenantService.
 */

/** The tenant of the request in `/api/users/info`. */
export interface IRequestTenant {
    _hid: string;
    /** The tenant's time zone in canonical spelling. Missing when the tenant has no valid zone. */
    timezone?: string;
}

/**
 * Reads the tenant a request works in.
 *
 * Registers no permission. The tenant is the caller's own request context, the tenant plugin
 * already picked it for this request, and only the hid and the zone go out.
 */
class TenantResolver {
    private static instance: TenantResolver;

    private constructor() {}

    public static getInstance(): TenantResolver {
        if (!TenantResolver.instance) {
            TenantResolver.instance = new TenantResolver();
        }
        return TenantResolver.instance;
    }

    /**
     * The hid and zone of the request tenant (`request.tenant`, set by the tenant plugin). Undefined
     * when there is no tenant or the hid names no tenant record, for example a wrong X-Tenant header.
     */
    public async getRequestTenant(tenant: string | undefined): Promise<IRequestTenant | undefined> {
        if (!tenant) {
            return undefined;
        }
        // A header that is no hid, or names no tenant, gives undefined. The caller still gets their user.
        const found = await TenantService.getInstance().getTenant(tenant);
        if (!found) {
            return undefined;
        }
        const output: IRequestTenant = { _hid: found.hid };
        if (found.timeZone) {
            output.timezone = found.timeZone;
        }
        return output;
    }

    /**
     * The hid of the default tenant (the oldest one) for a request without an X-Tenant header.
     * Undefined before the install, when there is no tenant.
     */
    public getDefaultTenantId(): Promise<string | undefined> {
        return TenantService.getInstance().getDefaultTenantId();
    }

    /** Forgets the cached tenants. The install calls it, its tenant write sends no content event. */
    public resetCache(): void {
        TenantService.getInstance().reset();
    }
}

export default TenantResolver;
