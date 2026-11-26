import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FALLBACK_TIME_ZONE, assertTimeZone, isTimeZone, resolveTimeZone } from "./zone.js";

/**
 * @file Specs of the zone rule: which strings are valid time zones, and which zone wins when the
 * user, the tenant or nobody has one.
 */

describe("FALLBACK_TIME_ZONE", () => {

    it("is UTC", () => {
        assert.equal(FALLBACK_TIME_ZONE, "UTC");
    });
});

describe("isTimeZone", () => {

    it("accepts IANA zones, also ones with a 30 or 45 minute offset", () => {
        assert.equal(isTimeZone("Europe/Berlin"), true);
        assert.equal(isTimeZone("America/New_York"), true);
        assert.equal(isTimeZone("Asia/Kolkata"), true);
        assert.equal(isTimeZone("Asia/Kathmandu"), true);
        assert.equal(isTimeZone("UTC"), true);
    });

    it("refuses unknown names, empty values and values that are no string", () => {
        assert.equal(isTimeZone("Mars/X"), false);
        assert.equal(isTimeZone(""), false);
        assert.equal(isTimeZone(" Europe/Berlin"), false);
        assert.equal(isTimeZone(undefined), false);
        assert.equal(isTimeZone(null), false);
        assert.equal(isTimeZone(1), false);
    });

    it("refuses a fixed offset, because a zone must be an IANA name", () => {
        assert.equal(isTimeZone("+01:00"), false);
        assert.equal(isTimeZone("-05:30"), false);
        // Intl takes these short forms too, they must stay refused
        assert.equal(isTimeZone("+0100"), false);
        assert.equal(isTimeZone("+01"), false);
        assert.equal(isTimeZone("-0530"), false);
    });
});

describe("assertTimeZone", () => {

    it("gives back a valid zone", () => {
        assert.equal(assertTimeZone("Asia/Kathmandu"), "Asia/Kathmandu");
    });

    it("throws a clear error that names the bad zone", () => {
        assert.throws(() => assertTimeZone("Mars/X"), /invalid time zone "Mars\/X"/);
        assert.throws(() => assertTimeZone(""), /invalid time zone ""/);
    });
});

describe("resolveTimeZone", () => {

    it("takes the zone of the user first", () => {
        assert.equal(resolveTimeZone("America/New_York", "Europe/Berlin"), "America/New_York");
    });

    it("takes the zone of the tenant when the user has none", () => {
        assert.equal(resolveTimeZone("", "Europe/Berlin"), "Europe/Berlin");
        assert.equal(resolveTimeZone(undefined, "Europe/Berlin"), "Europe/Berlin");
        assert.equal(resolveTimeZone(null, "Asia/Kolkata"), "Asia/Kolkata");
    });

    it("skips an invalid zone of the user", () => {
        assert.equal(resolveTimeZone("Mars/X", "Europe/Berlin"), "Europe/Berlin");
    });

    it("gives the fallback when no valid zone is left", () => {
        assert.equal(resolveTimeZone("Mars/X", undefined), FALLBACK_TIME_ZONE);
        assert.equal(resolveTimeZone(undefined, undefined), FALLBACK_TIME_ZONE);
        assert.equal(resolveTimeZone("", "Mars/Y"), FALLBACK_TIME_ZONE);
        assert.equal(resolveTimeZone(), FALLBACK_TIME_ZONE);
    });

    it("never gives the zone of the process", () => {
        const processZone = process.env.TZ;
        const resolved = resolveTimeZone(undefined, null);
        assert.equal(resolved, "UTC");
        if (processZone && processZone !== "UTC") {
            assert.notEqual(resolved, processZone);
        }
    });
});
