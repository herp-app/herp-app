import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatInZone } from "./format.js";

/**
 * @file Specs of formatInZone. The package test runs this file three times, with the process
 * zone as is, with TZ=America/Los_Angeles and with TZ=Pacific/Auckland. Every result here must be
 * the same in all three runs, because the zone is always the argument and never the process zone.
 */

/** 2026-03-28 23:30 UTC. In Berlin it is already 29.03. at 00:30, the night of the change to summer time. */
const BERLIN_NEW_DAY = Date.UTC(2026, 2, 28, 23, 30);

describe("formatInZone with a pattern", () => {

    it("formats the default herp pattern in the zone, not in the process zone", () => {
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", "dd.MM.yyyy HH:mm"), "29.03.2026 00:30");
        assert.equal(formatInZone(BERLIN_NEW_DAY, "America/Los_Angeles", "en-US", "dd.MM.yyyy HH:mm"), "28.03.2026 16:30");
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Pacific/Auckland", "en-US", "dd.MM.yyyy HH:mm"), "29.03.2026 12:30");
    });

    it("formats the patterns with seconds", () => {
        const instant = Date.UTC(2026, 2, 28, 23, 30, 5);
        assert.equal(formatInZone(instant, "Europe/Berlin", "en-US", "dd.MM.yyyy HH:mm:ss"), "29.03.2026 00:30:05");
        assert.equal(formatInZone(instant, "Europe/Berlin", "en-US", "HH:mm:ss"), "00:30:05");
    });

    it("formats each numeric token on its own", () => {
        const instant = Date.UTC(2026, 0, 5, 3, 4, 5, 67);
        const cases: [string, string][] = [
            ["y", "2026"], ["yy", "26"], ["yyyy", "2026"],
            ["M", "1"], ["MM", "01"], ["d", "5"], ["dd", "05"],
            ["H", "3"], ["HH", "03"], ["m", "4"], ["mm", "04"], ["s", "5"], ["ss", "05"],
            ["S", "0"], ["SS", "06"], ["SSS", "067"],
        ];
        for (const [pattern, expected] of cases) {
            assert.equal(formatInZone(instant, "UTC", "en-US", pattern), expected, pattern);
        }
        assert.equal(formatInZone(Date.UTC(2026, 11, 31, 22, 59, 59, 999), "UTC", "en-US", "M/d H S SS"), "12/31 22 9 99");
        assert.equal(formatInZone(Date.UTC(2009, 0, 1), "UTC", "en-US", "yy"), "09");
    });

    it("keeps quoted text and turns '' into one quote", () => {
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", "yyyy-MM-dd'T'HH"), "2026-03-29T00");
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", "''"), "'");
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", "H 'o''clock'"), "0 o'clock");
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", "'Day' d, 'Q' 'yyyy'"), "Day 29, Q yyyy");
    });

    it("keeps characters that are not letters as they are", () => {
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", "[d/M] -_ 1"), "[29/3] -_ 1");
    });

    it("throws on a token outside the supported set", () => {
        for (const pattern of ["Q", "yyyy Q", "YYYY", "yyy", "MMMMM", "ddd", "HHH", "EEEEE", "x", "XX", "Do", "P", "k"]) {
            assert.throws(() => formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", pattern), RangeError, pattern);
        }
    });

    it("gives month and weekday names in the locale and in the zone", () => {
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", "EEEE, MMMM d"), "Sunday, March 29");
        assert.equal(formatInZone(BERLIN_NEW_DAY, "America/Los_Angeles", "en-US", "EEEE, MMMM d"), "Saturday, March 28");
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", "E EE EEE MMM"), "Sun Sun Sun Mar");
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "de-DE", "EEEE, d. MMMM yyyy"), "Sonntag, 29. März 2026");
        assert.equal(formatInZone(Date.UTC(2026, 0, 15, 12), "Europe/Berlin", "de-DE", "MMMM"), "Januar");
    });

    it("formats the 12 hour clock around noon and midnight", () => {
        const zone = "Europe/Berlin";
        // Berlin is UTC+1 in January.
        assert.equal(formatInZone(Date.UTC(2026, 0, 14, 23, 5), zone, "en-US", "h:mm a hh"), "12:05 AM 12");
        assert.equal(formatInZone(Date.UTC(2026, 0, 15, 0, 5), zone, "en-US", "h:mm a hh"), "1:05 AM 01");
        assert.equal(formatInZone(Date.UTC(2026, 0, 15, 10, 59), zone, "en-US", "h:mm a hh"), "11:59 AM 11");
        assert.equal(formatInZone(Date.UTC(2026, 0, 15, 11, 0), zone, "en-US", "h:mm a hh"), "12:00 PM 12");
        assert.equal(formatInZone(Date.UTC(2026, 0, 15, 12, 5), zone, "en-US", "h:mm a hh"), "1:05 PM 01");
        assert.equal(formatInZone(Date.UTC(2026, 0, 15, 22, 59), zone, "en-US", "h:mm a hh"), "11:59 PM 11");
    });

    it("formats the offset of the zone in winter and in summer time", () => {
        const winter = Date.UTC(2026, 0, 15, 12);
        const summer = Date.UTC(2026, 6, 15, 12);
        assert.equal(formatInZone(winter, "Europe/Berlin", "en-US", "xxx XXX"), "+01:00 +01:00");
        assert.equal(formatInZone(summer, "Europe/Berlin", "en-US", "xxx XXX"), "+02:00 +02:00");
        assert.equal(formatInZone(winter, "America/Los_Angeles", "en-US", "xxx XXX"), "-08:00 -08:00");
        assert.equal(formatInZone(summer, "America/Los_Angeles", "en-US", "xxx XXX"), "-07:00 -07:00");
        assert.equal(formatInZone(winter, "Asia/Kathmandu", "en-US", "xxx"), "+05:45");
        assert.equal(formatInZone(winter, "UTC", "en-US", "xxx"), "+00:00");
        assert.equal(formatInZone(winter, "UTC", "en-US", "XXX"), "Z");
    });

    it("shows both 02:30 of the night back to winter time with their own offset", () => {
        assert.equal(formatInZone(Date.UTC(2026, 9, 25, 0, 30), "Europe/Berlin", "en-US", "HH:mm xxx"), "02:30 +02:00");
        assert.equal(formatInZone(Date.UTC(2026, 9, 25, 1, 30), "Europe/Berlin", "en-US", "HH:mm xxx"), "02:30 +01:00");
    });
});

describe("formatInZone with Intl options", () => {

    it("gives the Intl result in the zone", () => {
        const options: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
        const expected = new Intl.DateTimeFormat("de-DE", { ...options, timeZone: "Europe/Berlin" }).format(BERLIN_NEW_DAY);
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "de-DE", options), expected);
        assert.equal(expected, "29.03.2026, 00:30");
        assert.equal(formatInZone(BERLIN_NEW_DAY, "America/Los_Angeles", "en-US", { weekday: "long" }), "Saturday");
    });

    it("lets the zone argument win over a timeZone in the options", () => {
        const options: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tokyo" };
        assert.equal(formatInZone(BERLIN_NEW_DAY, "Europe/Berlin", "en-US", options), "00:30");
    });
});

describe("formatInZone input", () => {

    it("takes a Date, a number of milliseconds or an ISO string with an offset", () => {
        const expected = "29.03.2026 00:30";
        assert.equal(formatInZone(new Date(BERLIN_NEW_DAY), "Europe/Berlin", "en-US", "dd.MM.yyyy HH:mm"), expected);
        assert.equal(formatInZone("2026-03-28T23:30:00.000Z", "Europe/Berlin", "en-US", "dd.MM.yyyy HH:mm"), expected);
        assert.equal(formatInZone("2026-03-29T00:30:00+01:00", "Europe/Berlin", "en-US", "dd.MM.yyyy HH:mm"), expected);
    });

    it("throws on a string without an offset, because the process zone would read it", () => {
        assert.throws(() => formatInZone("2026-03-29T00:30:00", "Europe/Berlin", "en-US", "HH:mm"), RangeError);
        assert.throws(() => formatInZone("2026-03-29", "Europe/Berlin", "en-US", "HH:mm"), RangeError);
    });

    it("throws on an instant that is no time", () => {
        assert.throws(() => formatInZone(new Date(Number.NaN), "Europe/Berlin", "en-US", "HH:mm"), RangeError);
        assert.throws(() => formatInZone("not a date Z", "Europe/Berlin", "en-US", "HH:mm"), RangeError);
        assert.throws(() => formatInZone(Number.POSITIVE_INFINITY, "Europe/Berlin", "en-US", "HH:mm"), RangeError);
    });

    it("throws on a zone that does not exist", () => {
        assert.throws(() => formatInZone(BERLIN_NEW_DAY, "Mars/Olympus", "en-US", "HH:mm"), RangeError);
        assert.throws(() => formatInZone(BERLIN_NEW_DAY, "Mars/Olympus", "en-US", { hour: "2-digit" }), RangeError);
    });

    it("throws a herp-times error on a missing, empty or fixed offset zone, it never falls back to the process zone", () => {
        const zones = [undefined as unknown as string, null as unknown as string, "", "+01:00", "Mars/Olympus"];
        for (const zone of zones) {
            assert.throws(() => formatInZone(0, zone, "en-US", "HH"), /herp-times: invalid time zone/, String(zone));
            assert.throws(() => formatInZone(0, zone, "en-US", { hour: "2-digit", hourCycle: "h23" }), /herp-times: invalid time zone/, String(zone));
        }
    });

    it("throws on a number outside the range of Date", () => {
        for (const instant of [8.64e15 + 1, -8.64e15 - 1, 1e16, -1e16]) {
            assert.throws(() => formatInZone(instant, "UTC", "en-US", "dd.MM.yyyy"), /herp-times: invalid moment/, String(instant));
            assert.throws(() => formatInZone(instant, "UTC", "en-US", { year: "numeric" }), /herp-times: invalid moment/, String(instant));
        }
    });

    it("throws on ISO text with a day or time that does not exist", () => {
        for (const instant of ["2026-02-30T00:00Z", "2026-04-31T00:00Z", "2026-02-29T00:00Z", "2026-03-29T24:00Z"]) {
            assert.throws(() => formatInZone(instant, "UTC", "en-US", "yyyy-MM-dd"), /herp-times: invalid moment/, instant);
        }
    });

    it("reads text with the same strict ISO rule as toLocal", () => {
        for (const instant of ["Sun, 29 Mar 2026 00:30:00 +0100", "March 7 2026 10:00 +0100", "2026-03-07 10:00Z", " 2026-03-07T10:00Z"]) {
            assert.throws(() => formatInZone(instant, "UTC", "en-US", "HH:mm"), /herp-times: invalid moment/, instant);
        }
    });

    it("throws for a moment outside the years 1 to 9999 instead of printing a wrong year", () => {
        for (const instant of [Date.parse("+010000-06-15T12:00:00Z"), Date.parse("-000001-06-15T12:00:00Z")]) {
            assert.throws(() => formatInZone(instant, "UTC", "en-US", "yyyy-MM-dd"), /herp-times: .* out of the years 1 to 9999/);
            assert.throws(() => formatInZone(instant, "UTC", "en-US", { year: "numeric" }), /herp-times: .* out of the years 1 to 9999/);
        }
    });

    it("names an unsupported token in a herp-times error", () => {
        assert.throws(() => formatInZone(0, "UTC", "en-US", "Q"), /herp-times: the token "Q" is not supported/);
    });
});

describe("formatInZone details that date-fns has", () => {

    it("pads yyyy to four digits but not y in a year below 1000", () => {
        assert.equal(formatInZone(Date.UTC(999, 2, 15, 11), "UTC", "en-US", "y yyyy"), "999 0999");
    });

    it("gives AM and PM also in a locale with a 24 hour clock", () => {
        // Berlin is UTC+1 in January
        assert.equal(formatInZone(Date.UTC(2026, 0, 15, 11), "Europe/Berlin", "de-DE", "h:mm a"), "12:00 PM");
    });

    it("gives the month name in the form used inside a date", () => {
        const instant = Date.UTC(2026, 2, 15, 11);
        assert.equal(formatInZone(instant, "UTC", "pl-PL", "d MMMM"), "15 marca");
        assert.equal(formatInZone(instant, "UTC", "ru-RU", "d MMMM"), "15 марта");
        // the short form on its own would be "март"
        assert.equal(formatInZone(instant, "UTC", "ru-RU", "d MMM"), "15 мар.");
    });

    it("cuts an offset with seconds down to whole minutes like date-fns", () => {
        // local mean time of St. John's was -03:30:52 and of Tokyo +09:18:59
        assert.equal(formatInZone(Date.parse("1890-01-01T00:00:07Z"), "America/St_Johns", "en-US", "xxx XXX"), "-03:30 -03:30");
        assert.equal(formatInZone(Date.parse("0999-06-01T00:00:00Z"), "Asia/Tokyo", "en-US", "xxx"), "+09:18");
    });
});
