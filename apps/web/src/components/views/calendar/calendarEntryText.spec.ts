import type { IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import type { ICalendarOccurrence } from "./calendarTypes";
import { entryColorOf, entryTimeTextOf, entryTitleOf } from "./calendarEntryText";

/**
 * @file Tests what an entry of the calendar shows: its title (a template with pills, else the label
 * of its record), its colour (a fixed colour or the colour of its enumeration item, else none) and
 * the time text of its tooltip in the display zone, with the local time of its own zone when that
 * zone is another one. The texts never depend on the zone of the process.
 */

const record = (values: Record<string, unknown>): IValues => ({ _hid: "Content__x__appointment.1", ...values }) as IValues;

function occurrence(partial: Partial<ICalendarOccurrence>): ICalendarOccurrence {
    return {
        id: "a", hid: "a", record: record({}),
        start: new Date("2026-11-25T08:00:00.000Z"), end: new Date("2026-11-25T09:30:00.000Z"),
        startLocal: "2026-11-25T09:00", endLocal: "2026-11-25T10:30",
        allDay: false, background: false,
        ...partial,
    };
}

describe("entryTitleOf", () => {
    it("resolves the title template against the record", () => {
        expect(entryTitleOf("{{context(referencedContent:/title)}} at {{context(referencedContent:/place)}}", record({ title: "Meeting", place: "Room 2" }))).toBe("Meeting at Room 2");
    });

    it("takes the label of the record without a template", () => {
        expect(entryTitleOf(undefined, record({ _label: "Meeting" }))).toBe("Meeting");
    });

    it("takes the label when the template gives an empty text", () => {
        expect(entryTitleOf("{{context(referencedContent:/title)}}", record({ _label: "Fallback" }))).toBe("Fallback");
    });
});

describe("entryColorOf", () => {
    const items = { planned: { label: "Planned", color: "indigo" }, open: "Open", hex: { label: "Hex", color: "#336699" } };

    it("takes the fixed colour", () => {
        expect(entryColorOf({ colorToken: "teal" }, undefined, record({}))).toBe("var(--herp-color-accent-teal-fill)");
    });

    it("takes the colour of the enumeration item of the record", () => {
        expect(entryColorOf({ colorKey: "status" }, items, record({ status: "planned" }))).toBe("var(--herp-color-accent-indigo-fill)");
        expect(entryColorOf({ colorKey: "status" }, items, record({ status: "hex" }))).toBe("#336699");
    });

    it("gives no colour for an item without one, an unknown value or no colour setting", () => {
        expect(entryColorOf({ colorKey: "status" }, items, record({ status: "open" }))).toBeUndefined();
        expect(entryColorOf({ colorKey: "status" }, items, record({ status: "gone" }))).toBeUndefined();
        expect(entryColorOf({}, items, record({ status: "planned" }))).toBeUndefined();
    });
});

describe("entryTimeTextOf", () => {
    it("gives the time in the display zone", () => {
        expect(entryTimeTextOf(occurrence({}), "Europe/Berlin", "de-DE")).toBe("09:00–10:30");
    });

    it("adds the local time of its own zone when it is another one", () => {
        const tokyo = occurrence({
            start: new Date("2026-11-25T01:00:00.000Z"), end: new Date("2026-11-25T02:00:00.000Z"),
            startLocal: "2026-11-25T02:00", endLocal: "2026-11-25T03:00", timeZone: "Asia/Tokyo",
        });
        expect(entryTimeTextOf(tokyo, "Europe/Berlin", "de-DE")).toBe("02:00–03:00 · Asia/Tokyo 10:00–11:00");
    });

    it("gives the days of an all-day entry, the last day inclusive", () => {
        expect(entryTimeTextOf(occurrence({ allDay: true, startLocal: "2026-11-24", endLocal: "2026-11-27" }), "Europe/Berlin", "de-DE")).toBe("24.11.–26.11.");
        expect(entryTimeTextOf(occurrence({ allDay: true, startLocal: "2026-11-24", endLocal: "2026-11-25" }), "Europe/Berlin", "de-DE")).toBe("24.11.");
    });

    it("names the end day of a timed entry over midnight", () => {
        const late = occurrence({ startLocal: "2026-11-25T22:00", endLocal: "2026-11-26T01:00" });
        expect(entryTimeTextOf(late, "Europe/Berlin", "de-DE")).toBe("22:00–26.11. 01:00");
    });
});
