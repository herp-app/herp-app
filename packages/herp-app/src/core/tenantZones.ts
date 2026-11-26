import type { IAppManifestPermission, IListResponse, IValues } from "herp-types";
import type HerpConnect from "herp-connect";
import { currentTenant } from "herp-connect";
import { FALLBACK_TIME_ZONE, isTimeZone } from "herp-times";
import { isAxiosError } from "axios";
import type { AppTimeSource } from "./appTime.js";

/**
 * @file The time zone of each tenant, for `app.time()`. The app loads all tenants with one GET and
 * keeps them about 10 minutes. After that the old value answers at once and the tenants load again
 * in the background, so a core that does not answer never blocks a caller that has a zone. Callers
 * at the same time share one request. A tenant hid that is not known yet causes one reload, because
 * the tenant can be new, and the caller waits for it. When a reload fails the old value is served,
 * a zone almost never changes. A failed first load is not kept. Before the first request
 * the manifest must hold Content__system__tenants read, else the app role cannot read tenants.
 * A tenant without a valid zone gets FALLBACK_TIME_ZONE of herp-times.
 */

/** The manifest entry an app needs for `app.time()`. */
export const TENANTS_PERMISSION = "Content__system__tenants";

/** Where the tenants are listed, below the connector's route prefix. */
export const TENANTS_PATH = "/content/system/tenants";

/** How long the loaded tenants are kept, 10 minutes. */
export const TENANT_ZONES_MAX_AGE_MS = 10 * 60 * 1000;

/** The most tenants the core lists in one answer. */
const TENANTS_LIMIT = 500;

/** The entry as a manifest line, for the messages. */
const NEEDED_ENTRY = `${TENANTS_PERMISSION} with the action read`;

/**
 * Why the zone could not be found.
 *
 * - `notDeclared`: the manifest does not hold Content__system__tenants with read. No request was sent.
 * - `notInstalled`: the app has no credentials yet, or the core does not take them (401).
 * - `refused`: the core refused to list the tenants (403), for example the operator did not grant the entry.
 * - `unknownTenant`: the tenant is not in the list of the core, also after a reload, or the core lists no tenant.
 * - `failed`: anything else, for example the core is not reachable. A reload for an unknown tenant
 *   that fails throws its own reason too, not `unknownTenant`.
 */
export type AppTimeErrorReason = "notDeclared" | "notInstalled" | "refused" | "unknownTenant" | "failed";

/** A zone of a tenant that could not be found. */
export class AppTimeError extends Error {
    constructor(
        public readonly reason: AppTimeErrorReason,
        message: string,
        /** The http status the core answered, when it answered. */
        public readonly status?: number,
    ) {
        super(message);
        this.name = "AppTimeError";
    }
}

/** The zone of one tenant. */
export interface ITenantZone {
    /** The hid of the tenant. */
    tenant: string;
    zone: string;
    source: AppTimeSource;
}

/** Options of {@link TenantZones}. */
export interface ITenantZonesOptions {
    /** The clock in epoch milliseconds. Default is Date.now. */
    now?: () => number;
}

/** The tenants as loaded at one moment. */
interface ILoadedTenants {
    at: number;
    /** The stored zone of each tenant hid, as it is. */
    zones: Map<string, unknown>;
    /** The oldest tenant, the first row. */
    defaultTenant?: string;
}

/** The end of a load: the tenants to use, and the error when the load failed and old tenants are served. */
interface IReload {
    tenants: ILoadedTenants;
    failure?: AppTimeError;
}

/**
 * True when a manifest permission lets the app read tenants. A grant on a parent schema counts,
 * by whole "__" parts, like in the core.
 */
function grantsTenantRead(permission: IAppManifestPermission): boolean {
    // the manifest type has an index signature, so the fields are unknown here
    const { type, schema, actions } = permission;
    if (type !== "allow" || typeof schema !== "string" || schema === "") return false;
    if (!Array.isArray(actions) || !actions.some((action) => action === "read" || action === "all")) return false;
    return schema === TENANTS_PERMISSION || TENANTS_PERMISSION.startsWith(`${schema}__`);
}

/** True when the manifest permissions let the app read tenants. */
export function declaresTenantRead(permissions?: Array<IAppManifestPermission>): boolean {
    return permissions?.some(grantsTenantRead) ?? false;
}

/** The error a failed load becomes. */
function timeErrorOf(error: unknown): AppTimeError {
    const status = isAxiosError(error) ? error.response?.status : undefined;
    if (status === 401) {
        return new AppTimeError("notInstalled", "The core does not know this app as installed, for example after an uninstall.", status);
    }
    if (status === 403) {
        return new AppTimeError("refused", `The core refused to list the tenants. The app needs ${NEEDED_ENTRY} in its manifest, granted at install.`, status);
    }
    const why = status ? `the core answered ${status}` : error instanceof Error ? error.message : String(error);
    return new AppTimeError("failed", `Loading the tenants failed: ${why}`, status);
}

/** The time zone of each tenant, loaded once and kept for a while. One per HerpApp. */
export class TenantZones {

    private readonly _now: () => number;
    private _loaded?: ILoadedTenants;
    private _loading?: Promise<IReload>;
    /** Tenants whose missing zone was logged already. */
    private readonly _warned = new Set<string>();
    /** True while reloads fail and the old value is served, so it is logged once. */
    private _servingOld = false;

    constructor(
        private readonly _connector: HerpConnect,
        private readonly _permissions: Array<IAppManifestPermission> | undefined,
        options?: ITenantZonesOptions,
    ) {
        this._now = options?.now ?? Date.now;
    }

    /**
     * The zone of a tenant: the one named, null is the default tenant, else the tenant of the work
     * in progress, else the default tenant.
     *
     * @throws AppTimeError when the zone cannot be found, see {@link AppTimeErrorReason}
     */
    public async zoneOf(tenant?: string | null): Promise<ITenantZone> {
        if (!declaresTenantRead(this._permissions)) {
            throw new AppTimeError("notDeclared", `app.time() reads the tenants. Add ${NEEDED_ENTRY} to the permissions in manifest.yml.`);
        }
        if (!this._connector.config.apiKey) {
            throw new AppTimeError("notInstalled", "The app has no credentials yet. Call app.time() in onReady or later.");
        }

        const wanted = tenant === null ? undefined : tenant || currentTenant();
        const loaded = await this._tenantsFor(wanted);

        const hid = wanted ?? loaded.defaultTenant;
        if (!hid) {
            throw new AppTimeError("unknownTenant", "The core lists no tenant.");
        }
        if (!loaded.zones.has(hid)) {
            throw new AppTimeError("unknownTenant", `The tenant "${hid}" is not in the list of the core.`);
        }

        const zone = loaded.zones.get(hid);
        if (isTimeZone(zone)) {
            return { tenant: hid, zone, source: "tenant" };
        }
        if (!this._warned.has(hid)) {
            this._warned.add(hid);
            console.warn(`The tenant "${hid}" has no valid time zone, app.time() uses ${FALLBACK_TIME_ZONE}.`);
        }
        return { tenant: hid, zone: FALLBACK_TIME_ZONE, source: "fallback" };
    }

    /** Forget the loaded tenants, the next call loads them again. */
    public clear(): void {
        this._loaded = undefined;
        this._warned.clear();
    }

    /**
     * The tenants to look the wanted hid up in. Only the first load and an unknown hid wait for the
     * core. Old tenants answer at once and load again in the background.
     *
     * @throws AppTimeError when the first load fails, or the reload for an unknown hid fails
     */
    private async _tenantsFor(wanted?: string): Promise<ILoadedTenants> {
        const kept = this._loaded;
        if (!kept) {
            // nothing to serve yet, so a failure is thrown
            return (await this._reload()).tenants;
        }
        if (this._now() - kept.at >= TENANT_ZONES_MAX_AGE_MS) {
            // a failure is logged in _reload, the caller gets the old value
            this._reload().catch(() => undefined);
        }
        if (!wanted || kept.zones.has(wanted)) return kept;

        // a tenant can be new, so a hid that is not known causes one reload
        const reload = await this._reload();
        if (reload.failure) {
            // the old tenants do not have the hid, and the core was not asked with success
            throw reload.failure;
        }
        return reload.tenants;
    }

    /** Load the tenants, shared by callers at the same time. Serves the old value when it fails. */
    private _reload(): Promise<IReload> {
        if (!this._loading) {
            const loading = this._load()
                .then((loaded): IReload => {
                    this._loaded = loaded;
                    this._servingOld = false;
                    return { tenants: loaded };
                }, (error: unknown): IReload => {
                    const old = this._loaded;
                    if (!old) throw error;
                    if (!this._servingOld) {
                        this._servingOld = true;
                        console.warn(`${error instanceof Error ? error.message : String(error)} app.time() keeps the tenant zones it has.`);
                    }
                    return { tenants: old, failure: error instanceof AppTimeError ? error : timeErrorOf(error) };
                })
                .finally(() => {
                    if (this._loading === loading) this._loading = undefined;
                });
            this._loading = loading;
        }
        return this._loading;
    }

    /** One GET of all tenants in the default tenant, past the connector cache. */
    private async _load(): Promise<ILoadedTenants> {
        try {
            const result = await this._connector.rest.get<IListResponse<IValues>>(
                TENANTS_PATH,
                { sort: JSON.stringify({ createdAt: 1 }), limit: TENANTS_LIMIT },
                { tenant: null, cache: false },
            );
            const zones = new Map<string, unknown>();
            for (const record of result.data.data) {
                if (typeof record._hid === "string") zones.set(record._hid, record.timezone);
            }
            const first = result.data.data[0]?._hid;
            return { at: this._now(), zones, defaultTenant: typeof first === "string" ? first : undefined };
        } catch (error) {
            throw timeErrorOf(error);
        }
    }
}
