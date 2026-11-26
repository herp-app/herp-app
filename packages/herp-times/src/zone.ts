/**
 * @file The zone rule of herp. isTimeZone checks a zone name, resolveTimeZone picks the zone that
 * applies (the zone of the user, else the one of the tenant, else UTC). The zone of the process
 * or the browser never counts.
 */

/** The zone when neither the user nor the tenant has a valid one. */
export const FALLBACK_TIME_ZONE = "UTC";

/** A fixed offset like "+01:00". Intl takes it in newer runtimes, but a zone must be an IANA name. */
const OFFSET_ZONE = /^[+-]/;

/** True when the value is a time zone name that Intl knows, like "Europe/Berlin" or "UTC". */
export function isTimeZone(zone: unknown): zone is string {
    // Intl also refuses an empty name
    if (typeof zone !== "string" || OFFSET_ZONE.test(zone)) {
        return false;
    }
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: zone });
        return true;
    } catch {
        return false;
    }
}

/** Gives the zone back when it is valid, else throws an error that names it. */
export function assertTimeZone(zone: unknown): string {
    if (!isTimeZone(zone)) {
        throw new RangeError(`herp-times: invalid time zone ${JSON.stringify(zone) ?? String(zone)}`);
    }
    return zone;
}

/** The zone that applies: the first valid one of user and tenant, else FALLBACK_TIME_ZONE. */
export function resolveTimeZone(userZone?: string | null, tenantZone?: string | null): string {
    if (isTimeZone(userZone)) {
        return userZone;
    }
    if (isTimeZone(tenantZone)) {
        return tenantZone;
    }
    return FALLBACK_TIME_ZONE;
}
