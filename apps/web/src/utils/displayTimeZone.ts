import type { IValues } from "herp-types";
import { atom, useAtomValue } from "jotai";
import { isTimeZone, resolveTimeZone } from "herp-times";
import { selectedTenantAtom } from "../app/AppContext";
import { userAtom } from "../components/user/UserContext";
import { getHid } from "./helper";

/**
 * @file The display zone of the web (Pattern S): the time zone in which dates and times are shown
 * and in which a picked day starts. It is the zone of the user, else the zone of the selected
 * tenant, else FALLBACK_TIME_ZONE ("UTC"). The zone of the browser is never used. The atom is
 * derived, so a consumer never renders with an old zone after the user or the tenant changed.
 * Only the tenant list comes later, DisplayTimeZonePublisher writes it into tenantTimeZonesAtom.
 * When a role cannot read the tenant list, the publisher writes the tenant zone of /users/info
 * into infoTenantTimeZoneAtom instead. useTenantTimeZone gives the tenant zone alone for the planner.
 */

/** The part of a tenant record the display zone needs. */
export interface ITenantTimeZone extends IValues {
    timezone?: string;
}

/** The tenant list for the zone. DisplayTimeZonePublisher writes it, undefined until it is loaded. */
export const tenantTimeZonesAtom = atom<ITenantTimeZone[] | undefined>(undefined);
tenantTimeZonesAtom.debugLabel = "App:tenantTimeZones";

/** The tenant zone /users/info gave, and the selected tenant it was asked for (undefined for none). */
export interface IInfoTenantTimeZone {
    requestedFor: string | undefined;
    timezone?: string;
}

/**
 * The tenant zone from /users/info. DisplayTimeZonePublisher writes it only when the tenant list is
 * forbidden, undefined until it is loaded.
 */
export const infoTenantTimeZoneAtom = atom<IInfoTenantTimeZone | undefined>(undefined);
infoTenantTimeZoneAtom.debugLabel = "App:infoTenantTimeZone";

/** A fixed zone that wins over the rule. Only specs and previews set it. */
const fixedTimeZoneAtom = atom<string | undefined>(undefined);
fixedTimeZoneAtom.debugLabel = "App:fixedTimeZone";

/**
 * The zone of the selected tenant. When the selected hid is not in the list, or none is selected
 * yet, it takes the first tenant, the same one the tenant switcher then selects.
 */
function tenantZoneOf(tenants: ITenantTimeZone[] | undefined, selected: string | undefined): string | undefined {
    if (!tenants || tenants.length === 0) return undefined;
    const tenant = tenants.find((item) => getHid(item) === selected) ?? tenants[0];
    return tenant.timezone;
}

/**
 * The zone of the selected tenant alone, without the user's zone. Undefined while nobody is signed
 * in or while the tenant zone is not known yet. A known tenant without a valid zone gives
 * FALLBACK_TIME_ZONE. The tenant list wins. Without it (a role that cannot read tenants) the zone
 * comes from /users/info, but only when it was asked for the selected tenant.
 */
export const tenantTimeZoneAtom = atom((get): string | undefined => {
    // Signed out there is no tenant zone, also when the list is still in the cache.
    if (!get(userAtom)._hid) return undefined;
    const selected = get(selectedTenantAtom);
    const tenants = get(tenantTimeZonesAtom);
    if (tenants) return resolveTimeZone(undefined, tenantZoneOf(tenants, selected));
    // An answer for another tenant is old after a switch, so it does not count.
    const info = get(infoTenantTimeZoneAtom);
    if (info && info.requestedFor === selected) return resolveTimeZone(undefined, info.timezone);
    return undefined;
});
tenantTimeZoneAtom.debugLabel = "App:tenantTimeZone";

/**
 * The display zone. Signed out it is FALLBACK_TIME_ZONE. Setting a zone fixes it (for specs and
 * previews), setting undefined goes back to the rule.
 */
export const displayTimeZoneAtom = atom(
    (get): string => {
        const fixed = get(fixedTimeZoneAtom);
        if (fixed) return fixed;
        return resolveTimeZone(get(userAtom).timezone, get(tenantTimeZoneAtom));
    },
    (_get, set, zone: string | undefined) => {
        set(fixedTimeZoneAtom, zone);
    },
);
displayTimeZoneAtom.debugLabel = "App:displayTimeZone";

/**
 * The display zone once it is decided, else undefined: a fixed zone, a valid zone of the user, or
 * the known zone of the tenant. Before that the display zone is "UTC" for a moment. A view that
 * draws by the hour (the calendar) waits for this one, so its entries do not jump.
 */
export const knownDisplayTimeZoneAtom = atom((get): string | undefined => {
    const fixed = get(fixedTimeZoneAtom);
    if (fixed) return fixed;
    const userZone = get(userAtom).timezone;
    if (isTimeZone(userZone)) return userZone;
    return get(tenantTimeZoneAtom);
});
knownDisplayTimeZoneAtom.debugLabel = "App:knownDisplayTimeZone";

/** The display zone once it is decided, undefined before (see knownDisplayTimeZoneAtom). */
export function useKnownDisplayTimeZone(): string | undefined {
    return useAtomValue(knownDisplayTimeZoneAtom);
}

/** The display zone as an IANA name. It only reads the atom, so it is cheap in every table cell. */
export function useDisplayTimeZone(): string {
    return useAtomValue(displayTimeZoneAtom);
}

/**
 * The zone of the selected tenant as an IANA name, undefined until it is known. The planner uses
 * it for its days, so every user sees a record on the same day.
 */
export function useTenantTimeZone(): string | undefined {
    return useAtomValue(tenantTimeZoneAtom);
}
