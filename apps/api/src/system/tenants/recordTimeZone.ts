import type { IValues } from "../fields/BaseCollection.js";
import type { IFieldPreparation } from "../schemas/ISchema.js";
import { FALLBACK_TIME_ZONE } from "herp-times";
import { hidOf } from "../utils/helper.js";

/**
 * @file The time zone a write uses for the time values of a record: the zone of the record's
 * tenant, else the zone of the default tenant, else UTC (FALLBACK_TIME_ZONE). Field types that turn
 * a local time into a moment or a moment into a day (dateRange, dateOnly) ask for it in their
 * preparation pass and hand the result to their validate. A record without a tenant (a
 * configuration file, an entity without a tenant scope) gets the zone of the default tenant.
 */

/** What the preparation pass of such a field hands to its validate. */
export interface IPreparedTimeZone {
    timeZone: string;
}

/** The value of a field in its preparation call. Inside a list the key is the index of the entry. */
export function preparedOwnValue(preparation: IFieldPreparation, fallbackPath: ReadonlyArray<string>, name: string): unknown {
    const path = preparation.path ?? fallbackPath;
    const ownKey = path[path.length - 1] ?? name;
    return preparation.values?.[ownKey];
}

/** The hid of the record's tenant, from the written values, else from the stored ones. Empty when there is none. */
function tenantOf(rootValues: IValues | undefined, rootValuesBefore: IValues | undefined): string {
    const tenant = rootValues?.tenant ?? rootValuesBefore?.tenant;
    if (tenant === undefined || tenant === null || tenant === "") {
        return "";
    }
    return hidOf(tenant);
}

/**
 * The zone for the time values of a record: its tenant's zone, else the default tenant's zone,
 * else FALLBACK_TIME_ZONE. A failed database read throws, so a write never takes a wrong zone.
 */
export async function recordTimeZone(rootValues: IValues | undefined, rootValuesBefore: IValues | undefined): Promise<string> {
    // Imported late: TenantService reads through ContentService, which loads the field types, so
    // a static import would close a cycle back onto the field that calls this.
    const { default: TenantService } = await import("./TenantService.js");
    const tenants = TenantService.getInstance();
    const tenantHid = tenantOf(rootValues, rootValuesBefore);
    const tenantZone = tenantHid ? await tenants.getTimeZone(tenantHid) : undefined;
    return tenantZone ?? await tenants.getTimeZone() ?? FALLBACK_TIME_ZONE;
}

/** The zone a preparation handed to validate for the field at this path, if any. */
export function preparedTimeZone(prepared: Map<string, unknown> | undefined, path: ReadonlyArray<string>): string | undefined {
    const result = prepared?.get(path.join("/")) as Partial<IPreparedTimeZone> | undefined;
    return typeof result?.timeZone === "string" ? result.timeZone : undefined;
}
