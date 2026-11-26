import type { IValues } from "herp-types";
import { atom, useAtomValue } from "jotai";
import { resolveTimeZone } from "herp-times";
import { selectedTenantAtom } from "../app/AppContext";
import { userAtom } from "../components/user/UserContext";
import { getHid } from "./helper";

/**
 * @file The display zone of the web (Pattern S): the time zone in which dates and times are shown
 * and in which a picked day starts. It is the zone of the user, else the zone of the selected
 * tenant, else FALLBACK_TIME_ZONE ("UTC"). The zone of the browser is never used. The atom is
 * derived, so a consumer never renders with an old zone after the user or the tenant changed.
 * Only the tenant list comes later, DisplayTimeZonePublisher writes it into tenantTimeZonesAtom.
 */

/** The part of a tenant record the display zone needs. */
export interface ITenantTimeZone extends IValues {
    timezone?: string;
}

/** The tenant list for the zone. DisplayTimeZonePublisher writes it, undefined until it is loaded. */
export const tenantTimeZonesAtom = atom<ITenantTimeZone[] | undefined>(undefined);
tenantTimeZonesAtom.debugLabel = "App:tenantTimeZones";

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
 * The display zone. Signed out it is FALLBACK_TIME_ZONE. Setting a zone fixes it (for specs and
 * previews), setting undefined goes back to the rule.
 */
export const displayTimeZoneAtom = atom(
    (get): string => {
        const fixed = get(fixedTimeZoneAtom);
        if (fixed) return fixed;
        const user = get(userAtom);
        // Signed out there is no tenant zone, also when the list is still in the cache.
        const tenantZone = user._hid ? tenantZoneOf(get(tenantTimeZonesAtom), get(selectedTenantAtom)) : undefined;
        return resolveTimeZone(user.timezone, tenantZone);
    },
    (_get, set, zone: string | undefined) => {
        set(fixedTimeZoneAtom, zone);
    },
);
displayTimeZoneAtom.debugLabel = "App:displayTimeZone";

/** The display zone as an IANA name. It only reads the atom, so it is cheap in every table cell. */
export function useDisplayTimeZone(): string {
    return useAtomValue(displayTimeZoneAtom);
}
