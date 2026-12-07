import type { IValues } from "../fields/BaseCollection.js";
import type User from "./User.js";
import { presentUserValues, selfUserValues } from "./userProjections.js";

/**
 * @file Specs of the user projections outside the content API. The caller's own view
 * (`/api/users/info`) carries their time zone, so the web can show dates in it. The view other
 * participants get (presence, form collaborators) does not, and neither view hands out a credential.
 */

const ALICE = "Content__system__users.6ace02129dfd2ab0d4abfe30";
const ROLE = "Content__system__roles.6ace0212f91ae307b315a583";

function storedUser(extra: IValues = {}): IValues {
    return {
        _hid: ALICE,
        realName: "Alice",
        username: "alice",
        email: "alice@example.com",
        password: "$2a$08$hash",
        language: "de",
        roles: [ROLE],
        ...extra,
    };
}

/** A user as presentUserValues reads it: the stored values and the hid. */
function userOf(values: IValues): User {
    return { _hid: { toString: () => String(values._hid) }, cloneValues: () => ({ ...values }) } as unknown as User;
}

describe("userProjections: the user's time zone", () => {

    it("gives the caller their own time zone in /users/info", () => {
        const own = selfUserValues(storedUser({ timezone: "America/New_York" }));
        expect(own.timezone).toBe("America/New_York");
        expect(own.roles).toEqual([ROLE]);
        expect(own.language).toBe("de");
        expect(own).not.toHaveProperty("password");
    });

    it("also reads the zone from a loaded user", () => {
        expect(selfUserValues(userOf(storedUser({ timezone: "Asia/Tokyo" }))).timezone).toBe("Asia/Tokyo");
    });

    it("leaves the key out when the user has no zone, so the tenant's zone applies", () => {
        expect(Object.keys(selfUserValues(storedUser()))).not.toContain("timezone");
        // A cleared field is stored as null: it is no zone either.
        expect(Object.keys(selfUserValues(storedUser({ timezone: null })))).not.toContain("timezone");
    });

    it("never gives other participants the zone of a user", () => {
        const present = presentUserValues(userOf(storedUser({ timezone: "America/New_York" })));
        expect(Object.keys(present)).not.toContain("timezone");
        expect(Object.keys(present)).not.toContain("roles");
        expect(Object.keys(present)).not.toContain("password");
        expect(present).toEqual({
            _hid: ALICE,
            realName: "Alice",
            username: "alice",
            email: "alice@example.com",
            language: "de",
        });
    });
});
