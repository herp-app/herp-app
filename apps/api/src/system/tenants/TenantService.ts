import { canonicalTimeZone } from "herp-times";
import Mongoose from "mongoose";
import type { IValues } from "../fields/BaseCollection.js";
import ContentService from "../content/ContentService.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import EventLogService from "../eventLogs/EventLogService.js";
import NotFoundError from "../systemLogMessages/NotFoundError.js";

/**
 * @file The tenants as the system needs them: the default tenant (the oldest one) and the time zone
 * of a tenant. Both are read once and kept until a tenant is written. The content bus announces
 * each write of system/tenants. A system-layer write (the install) sends no event, so it calls
 * reset(). A failed database read throws, only a missing tenant gives undefined. The service checks
 * no permission, callers in src/api reach it through the TenantResolver.
 */

const TENANT_BUNDLE = "system";
const TENANT_ENTITY = "tenants";
const TENANT_COLLECTION = `${TENANT_BUNDLE}__${TENANT_ENTITY}`;

/** A tenant as this service gives it out. */
export interface ITenantInfo {
    /** The full hid of the tenant. */
    hid: string;
    /** The tenant's zone in canonical spelling. Missing when the tenant has no valid zone. */
    timeZone?: string;
}

/** The key a tenant is kept under: the id part of the hid, so a full hid and its id part share it. */
function tenantKey(hid: string): string {
    const parts = hid.split(".");
    return parts.length === 2 ? parts[1] : parts[0];
}

/** The stored zone in canonical spelling, or undefined when it is missing or not a valid zone. */
function storedTimeZone(value: unknown): string | undefined {
    if (typeof value !== "string") {
        return undefined;
    }
    try {
        // Throws on an invalid zone, also on an offset like "+01:00"
        return canonicalTimeZone(value);
    } catch {
        return undefined;
    }
}

/**
 * Reads tenants for the system layer, with a cache.
 *
 * Only found tenants are kept. A missing tenant is read again next time, so a wrong hid can not
 * fill the cache, and the first tenant is found as soon as the install made it. A failed read is
 * not kept either.
 */
class TenantService {
    private static instance: TenantService;

    /** The default tenant id, as a promise so calls at the same time share one read. */
    private _defaultTenantId: Promise<string | undefined> | undefined;
    /** Tenants by the id part of their hid. */
    private _tenants = new Map<string, Promise<ITenantInfo | undefined>>();

    /** Listens for tenant writes from the start, so no read path can skip it. */
    private constructor() {
        EventLogService.getInstance().on(["content", TENANT_BUNDLE, TENANT_ENTITY], ["create", "update", "delete"], () => {
            this.reset();
        });
    }

    public static getInstance(): TenantService {
        if (!TenantService.instance) {
            TenantService.instance = new TenantService();
        }
        return TenantService.instance;
    }

    /** The hid of the default tenant, the oldest one. Undefined before the install, when there is none. */
    public getDefaultTenantId(): Promise<string | undefined> {
        if (this._defaultTenantId) {
            return this._defaultTenantId;
        }
        const load = this._loadDefaultTenantId();
        this._defaultTenantId = load;
        // No tenant yet, or a failed read: read again next time. A reset may have dropped this read
        // already, then a newer one stays.
        const forget = () => {
            if (this._defaultTenantId === load) {
                this._defaultTenantId = undefined;
            }
        };
        load.then((id) => { if (!id) { forget(); } }, forget);
        return load;
    }

    /**
     * The tenant with the given hid, or its id part. Undefined when the hid is empty, is no hid or
     * names no tenant. It never throws for a wrong hid, only when the database read fails.
     */
    public getTenant(hid: string): Promise<ITenantInfo | undefined> {
        if (!hid) {
            return Promise.resolve(undefined);
        }
        const key = tenantKey(hid);
        const cached = this._tenants.get(key);
        if (cached) {
            return cached;
        }
        const load = this._loadTenant(hid);
        this._tenants.set(key, load);
        const forget = () => {
            if (this._tenants.get(key) === load) {
                this._tenants.delete(key);
            }
        };
        load.then((tenant) => { if (!tenant) { forget(); } }, forget);
        return load;
    }

    /**
     * The time zone of a tenant in canonical spelling. Without a hid it is the zone of the default
     * tenant. Undefined when that tenant is not there or has no valid zone. The caller picks the
     * fallback (herp-times FALLBACK_TIME_ZONE). A failed database read throws, so a caller never
     * takes a wrong zone for a missing one.
     */
    public async getTimeZone(tenantHid?: string): Promise<string | undefined> {
        const hid = tenantHid || await this.getDefaultTenantId();
        if (!hid) {
            return undefined;
        }
        return (await this.getTenant(hid))?.timeZone;
    }

    /** Forgets every cached tenant. The install calls it after it wrote the first tenant. */
    public reset(): void {
        this._defaultTenantId = undefined;
        this._tenants.clear();
    }

    private async _loadDefaultTenantId(): Promise<string | undefined> {
        const schema = ContentService.getInstance().getContentSchemaByName(TENANT_BUNDLE, TENANT_ENTITY);
        const docs = await MongoAdapter.getInstance().findDocuments(TENANT_COLLECTION, schema, { sort: { createdAt: 1 }, limit: 1 });
        return docs[0]?._hid?.toString();
    }

    private async _loadTenant(hid: string): Promise<ITenantInfo | undefined> {
        if (!Mongoose.Types.ObjectId.isValid(tenantKey(hid))) {
            // No hid, so no tenant can have it
            return undefined;
        }
        let values: IValues;
        try {
            // Read as stored, without a build. A build refuses a stored zone that is no longer valid,
            // and the tenant would then look missing.
            values = await MongoAdapter.getInstance().findDocumentById(TENANT_COLLECTION, hid);
        } catch (error) {
            // No tenant with this hid. Every other error goes on to the caller.
            if (error instanceof NotFoundError) {
                return undefined;
            }
            throw error;
        }
        const tenant: ITenantInfo = { hid: String(values._hid ?? hid) };
        const timeZone = storedTimeZone(values.timezone);
        if (timeZone) {
            tenant.timeZone = timeZone;
        }
        return tenant;
    }
}

export default TenantService;
