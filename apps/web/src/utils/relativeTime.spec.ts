import { describe, expect, it, vi } from "vitest";
import { absoluteTimestamp, formatTimestamp, localeTimestamp } from "./relativeTime";

/**
 * @file Unit tests of the timestamp texts in a display zone. They never use the zone of the process,
 * so run this spec also under a process zone like TZ=Europe/Berlin or TZ=Pacific/Auckland. The
 * moment 2026-03-28T23:30Z is the evening of the 28th in New York and already the 29th in Berlin
 * and Auckland, so a text in the process zone shows the wrong day. The locale timestamp follows
 * the browser locale, so one case makes that locale German.
 */

const MOMENT = new Date("2026-03-28T23:30:00.000Z");
const NEW_YORK = "America/New_York";
const BERLIN = "Europe/Berlin";

describe("formatTimestamp", () => {
    it("formats the moment with the date-fns pattern in the zone", () => {
        expect(formatTimestamp(MOMENT, NEW_YORK, "dd.MM.yyyy HH:mm")).toBe("28.03.2026 19:30");
        expect(formatTimestamp(MOMENT, BERLIN, "dd.MM.yyyy HH:mm")).toBe("29.03.2026 00:30");
        expect(formatTimestamp(MOMENT, NEW_YORK, "HH:mm:ss")).toBe("19:30:00");
    });

    it("writes names in English, like date-fns without a locale", () => {
        expect(formatTimestamp(MOMENT, NEW_YORK, "EEE d MMM yyyy")).toBe("Sat 28 Mar 2026");
    });

    it("falls back to the default format in the zone when the pattern is bad", () => {
        expect(formatTimestamp(MOMENT, NEW_YORK, "Q")).toBe("28.03.2026 19:30");
        expect(formatTimestamp(MOMENT, NEW_YORK, "Q", "HH:mm")).toBe("19:30");
    });
});

describe("absoluteTimestamp", () => {
    it("shows the moment with seconds in the zone", () => {
        expect(absoluteTimestamp(MOMENT, NEW_YORK)).toBe("28.03.2026 19:30:00");
        expect(absoluteTimestamp(MOMENT, BERLIN)).toBe("29.03.2026 00:30:00");
        expect(absoluteTimestamp(MOMENT, NEW_YORK, "yyyy-MM-dd HH:mm")).toBe("2026-03-28 19:30:00");
    });

    it("falls back to the default format with seconds in the zone, not to the ISO text", () => {
        expect(absoluteTimestamp(MOMENT, NEW_YORK, "Q")).toBe("28.03.2026 19:30:00");
    });
});

describe("localeTimestamp", () => {
    it("shows the moment in the zone with the look of toLocaleString", () => {
        const text = localeTimestamp("2026-03-28T23:30:00.000Z", NEW_YORK);
        expect(text).toMatch(/\b28\b/);
        expect(text).toMatch(/\b(7|19):30:00\b/);
        const berlin = localeTimestamp(MOMENT, BERLIN);
        expect(berlin).toMatch(/\b29\b/);
        expect(berlin).toMatch(/\b(12|00?):30:00\b/);
    });

    it("has the look of toLocaleString in the same zone", () => {
        expect(localeTimestamp(MOMENT, NEW_YORK)).toBe(MOMENT.toLocaleString(undefined, { timeZone: NEW_YORK }));
    });

    it("uses the locale of the browser, not a fixed one", () => {
        // The test process runs in en-US, so make the browser locale German for this case.
        const original = Intl.DateTimeFormat.prototype.resolvedOptions;
        const spy = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) {
            return { ...original.call(this), locale: "de-DE" };
        });
        try {
            expect(localeTimestamp(MOMENT, NEW_YORK)).toBe("28.3.2026, 19:30:00");
        } finally {
            spy.mockRestore();
        }
    });

    it("gives a value that is no moment back as it is", () => {
        expect(localeTimestamp("soon", NEW_YORK)).toBe("soon");
        expect(localeTimestamp("2026-03-28T23:30", NEW_YORK)).toBe("2026-03-28T23:30");
    });
});
