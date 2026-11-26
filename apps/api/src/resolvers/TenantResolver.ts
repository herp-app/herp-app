import ContentService from "../system/content/ContentService.js";

/**
 * @file Provider of the request tenant as `/api/users/info` names it: its hid and its time zone.
 * The caller gets it without a read right on tenants, so the web knows the tenant zone for every
 * role. It hands out nothing else of the tenant record.
 */

/** The tenant of the request in `/api/users/info`. */
export interface IRequestTenant {
    _hid: string;
    /** The tenant's time zone as stored. Missing when the tenant has none. */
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
        let values;
        try {
            const content = await ContentService.getInstance().getByNameAndId({ bundle: "system", entity: "tenants", id: tenant });
            values = content.values;
        } catch {
            // A header that is no hid, or names no tenant. The caller still gets their user.
            return undefined;
        }
        const output: IRequestTenant = { _hid: String(values._hid) };
        if (typeof values.timezone === "string") {
            output.timezone = values.timezone;
        }
        return output;
    }
}

export default TenantResolver;
