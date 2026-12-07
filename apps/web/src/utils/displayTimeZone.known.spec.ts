import type { IUser } from "herp-types";
import { describe, expect, it } from "vitest";
import { createStore } from "jotai";

/**
 * @file Tests when the display zone is known. Before the user and the tenant zone are loaded,
 * useDisplayTimeZone gives "UTC", and a view that draws by the hour (the calendar) would draw in
 * the wrong place and then jump. knownDisplayTimeZoneAtom is undefined until the zone is decided:
 * a valid zone of the user, the known zone of the tenant, or a fixed zone of a spec or preview.
 */

// No cookie refresh at import: the test signs the user in itself.
window.history.replaceState(null, "", "/install");

const { displayTimeZoneAtom, knownDisplayTimeZoneAtom, tenantTimeZonesAtom } = await import("./displayTimeZone");
const { userAtom } = await import("../components/user/UserContext");
const { selectedTenantAtom } = await import("../app/AppContext");

const TENANT = "Content__system__tenants.6b069f59dd5a8e6cfc210c6a";

function signedIn(timezone?: string) {
    const store = createStore();
    store.set(userAtom, { _hid: "Content__system__users.6b069f5800d0836a3c509868", timezone } as unknown as IUser);
    store.set(selectedTenantAtom, TENANT);
    return store;
}

describe("knownDisplayTimeZoneAtom", () => {
    it("is undefined while neither the user nor the tenant zone is known", () => {
        expect(signedIn().get(knownDisplayTimeZoneAtom)).toBeUndefined();
    });

    it("is the zone of the user at once, also before the tenant zone is known", () => {
        expect(signedIn("Asia/Tokyo").get(knownDisplayTimeZoneAtom)).toBe("Asia/Tokyo");
    });

    it("waits for the tenant zone when the zone of the user is not valid", () => {
        expect(signedIn("Mars/Base").get(knownDisplayTimeZoneAtom)).toBeUndefined();
    });

    it("is the zone of the tenant once the tenant list is loaded", () => {
        const store = signedIn();
        store.set(tenantTimeZonesAtom, [{ _hid: TENANT, timezone: "Europe/Berlin" }]);
        expect(store.get(knownDisplayTimeZoneAtom)).toBe("Europe/Berlin");
    });

    it("is a fixed zone of a spec or a preview", () => {
        const store = signedIn();
        store.set(displayTimeZoneAtom, "Pacific/Auckland");
        expect(store.get(knownDisplayTimeZoneAtom)).toBe("Pacific/Auckland");
    });
});
