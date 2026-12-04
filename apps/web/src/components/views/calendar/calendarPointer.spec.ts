import { describe, expect, it } from "vitest";
import type { ICalendarOccurrence } from "./calendarTypes";
import { shiftTarget, targetAt, type ICalendarGeometry } from "./calendarPointer";

/**
 * @file Tests which target lies under the pointer during a drag or a create: a slot of the time
 * grid (day and snapped minute, with the grab offset of the entry), the all-day band, or a day cell
 * of the month. Outside every area there is no target. Pure geometry, no zone.
 */

// three day columns of 100 px, the grid starts at y = 200 (minute 0), an hour is 60 px
const GRID: ICalendarGeometry = {
    columns: [
        { day: "2026-11-23", left: 0, right: 100 },
        { day: "2026-11-24", left: 100, right: 200 },
        { day: "2026-11-25", left: 200, right: 300 },
    ],
    gridTop: 200,
    hourHeight: 60,
    band: { top: 120, bottom: 160 },
};

describe("targetAt", () => {
    it("gives the slot under the pointer, snapped", () => {
        // x 150 is the second day, y 200 + 9.2 h * 60 = 752 is 09:12, snapped to 15 minutes is 09:15
        expect(targetAt(150, 752, GRID, 15)).toEqual({ kind: "slot", day: "2026-11-24", minute: 555 });
    });

    it("takes off the grab offset, so the entry does not jump to the pointer", () => {
        // the pointer is 30 minutes below the top of the entry
        expect(targetAt(150, 200 + 10 * 60, GRID, 15, 30)).toEqual({ kind: "slot", day: "2026-11-24", minute: 570 });
    });

    it("keeps a slot inside the day", () => {
        expect(targetAt(50, 100 + 200 + 24 * 60, GRID, 15)).toEqual({ kind: "slot", day: "2026-11-23", minute: 1425 });
        expect(targetAt(50, 210, GRID, 15, 60)).toEqual({ kind: "slot", day: "2026-11-23", minute: 0 });
    });

    it("gives the all-day band of the day under the pointer", () => {
        expect(targetAt(250, 140, GRID, 15)).toEqual({ kind: "allDay", day: "2026-11-25" });
    });

    it("gives nothing outside the columns or above the band", () => {
        expect(targetAt(350, 500, GRID, 15)).toBeUndefined();
        expect(targetAt(150, 100, GRID, 15)).toBeUndefined();
    });

    it("gives the month cell under the pointer", () => {
        const month: ICalendarGeometry = {
            columns: [],
            monthCells: [
                { day: "2026-11-02", left: 0, right: 100, top: 0, bottom: 80 },
                { day: "2026-11-03", left: 100, right: 200, top: 0, bottom: 80 },
            ],
        };
        expect(targetAt(120, 40, month, 15)).toEqual({ kind: "monthDay", day: "2026-11-03" });
        expect(targetAt(120, 90, month, 15)).toBeUndefined();
    });

    it("rounds down when asked, so a click starts in the slot under the pointer", () => {
        // 09:12 is in the 09:00 slot
        expect(targetAt(150, 752, GRID, 15, 0, { round: "floor" })).toEqual({ kind: "slot", day: "2026-11-24", minute: 540 });
    });

    it("lets a resize end at midnight", () => {
        expect(targetAt(50, 200 + 24 * 60 - 1, GRID, 15, 0, { maxMinute: 1440 })).toEqual({ kind: "slot", day: "2026-11-23", minute: 1440 });
    });

    it("gives no slot outside the visible part of the scrolled grid", () => {
        const scrolled: ICalendarGeometry = { ...GRID, gridTop: -400, viewport: { top: 180, bottom: 900 } };
        // above the visible part (behind the day headers) there is no slot
        expect(targetAt(150, 170, scrolled, 15)).toBeUndefined();
        expect(targetAt(150, 200, scrolled, 15)).toEqual({ kind: "slot", day: "2026-11-24", minute: 600 });
    });
});

const occurrence = (startLocal: string, endLocal: string, allDay = false): ICalendarOccurrence => ({
    id: "a", hid: "a", record: { _hid: "a" }, start: new Date(0), end: new Date(0), startLocal, endLocal, allDay, background: false,
});

describe("shiftTarget", () => {
    it("moves a timed entry by the way of the pointer, also when it was grabbed on its second day", () => {
        // Mon 22:00 to Tue 02:00, grabbed on Tuesday at 01:00 and moved 15 minutes down
        const night = occurrence("2026-11-23T22:00", "2026-11-24T02:00");
        expect(shiftTarget(night, { kind: "slot", day: "2026-11-24", minute: 60 }, { kind: "slot", day: "2026-11-24", minute: 75 }))
            .toEqual({ kind: "slot", day: "2026-11-23", minute: 1335 });
    });

    it("moves a timed entry to another day by the days and minutes of the pointer", () => {
        const meeting = occurrence("2026-11-25T09:00", "2026-11-25T10:00");
        expect(shiftTarget(meeting, { kind: "slot", day: "2026-11-25", minute: 570 }, { kind: "slot", day: "2026-11-26", minute: 600 }))
            .toEqual({ kind: "slot", day: "2026-11-26", minute: 570 });
    });

    it("moves a bar of several days by the days of the pointer, not to the pointer", () => {
        const week = occurrence("2026-11-23", "2026-11-28", true);
        expect(shiftTarget(week, { kind: "allDay", day: "2026-11-27" }, { kind: "allDay", day: "2026-11-28" }))
            .toEqual({ kind: "allDay", day: "2026-11-24" });
        expect(shiftTarget(week, { kind: "monthDay", day: "2026-11-27" }, { kind: "monthDay", day: "2026-12-04" }))
            .toEqual({ kind: "monthDay", day: "2026-11-30" });
    });

    it("keeps the target when the entry changes its kind (into the band or out of it)", () => {
        const meeting = occurrence("2026-11-25T09:00", "2026-11-25T10:00");
        expect(shiftTarget(meeting, { kind: "slot", day: "2026-11-25", minute: 570 }, { kind: "allDay", day: "2026-11-26" }))
            .toEqual({ kind: "allDay", day: "2026-11-26" });
        const holiday = occurrence("2026-11-27", "2026-11-28", true);
        expect(shiftTarget(holiday, { kind: "allDay", day: "2026-11-27" }, { kind: "slot", day: "2026-11-27", minute: 600 }))
            .toEqual({ kind: "slot", day: "2026-11-27", minute: 600 });
    });

    it("keeps the target when nothing was grabbed", () => {
        const meeting = occurrence("2026-11-25T09:00", "2026-11-25T10:00");
        expect(shiftTarget(meeting, undefined, { kind: "slot", day: "2026-11-26", minute: 600 })).toEqual({ kind: "slot", day: "2026-11-26", minute: 600 });
    });
});
