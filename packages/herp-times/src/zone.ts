/**
 * @file The zone rule of herp. isTimeZone checks a zone name, resolveTimeZone picks the zone that
 * applies (the zone of the user, else the one of the tenant, else UTC). The zone of the process
 * or the browser never counts. isTimeZone remembers the valid zones, because a calendar asks for
 * the same zone very often and building an Intl.DateTimeFormat is slow.
 */

/** The zone when neither the user nor the tenant has a valid one. */
export const FALLBACK_TIME_ZONE = "UTC";

/** A fixed offset like "+01:00". Intl takes it in newer runtimes, but a zone must be an IANA name. */
const OFFSET_ZONE = /^[+-]/;

/**
 * The most zone names the cache keeps. There are about 600 IANA names. Intl takes any letter case,
 * so a client could send endless spellings of one zone, and the cache must not grow with them.
 */
export const MAX_CACHED_ZONES = 1000;

/** The zone names that were valid once. Only valid names go in, an invalid name is checked again on each call. */
const VALID_ZONES = new Set<string>();

/** How many zone names the cache holds. Only for tests. */
export function cachedZoneCount(): number {
    return VALID_ZONES.size;
}

/** True when the value is a time zone name that Intl knows, like "Europe/Berlin" or "UTC". */
export function isTimeZone(zone: unknown): zone is string {
    // Intl also refuses an empty name
    if (typeof zone !== "string" || OFFSET_ZONE.test(zone)) {
        return false;
    }
    if (VALID_ZONES.has(zone)) {
        return true;
    }
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: zone });
        // a full cache still answers, it only stops learning new spellings
        if (VALID_ZONES.size < MAX_CACHED_ZONES) {
            VALID_ZONES.add(zone);
        }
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
