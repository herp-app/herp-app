import { toInstant, type Day } from "herp-times";
import { describe, expect, it } from "vitest";
import { occurrencesOf } from "./calendarOccurrences";
import { splitOccurrences } from "./calendarSplit";
import type { ICalendarOccurrence, ICalendarSegment } from "./calendarTypes";

/**
 * @file Unit tests of the split of calendar occurrences. All-day entries and timed entries of 24
 * hours and more become bars. Shorter timed entries and all timed background entries are cut into
 * one segment per shown day, in wall minutes of the local texts. So a day of a time change still has 1440 minutes (decision 12a).
 * Hidden weekend days get no segment. The split reads only the local texts, so the zone of the
 * process never changes a result (TZ=America/Los_Angeles, TZ=Pacific/Auckland).
 */

const BERLIN = "Europe/Berlin";

/** Monday 2026-11-23 to Sunday 2026-11-29. */
const WEEK: Day[] = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"];
/** The same week without Saturday and Sunday. */
const WORK_WEEK: Day[] = WEEK.slice(0, 5);

/** A timed occurrence from Berlin local texts. */
function timed(id: string, startLocal: string, endLocal: string, background = false): ICalendarOccurrence {
    return {
        id,
        hid: id,
        record: { _hid: id },
        start: toInstant(startLocal, BERLIN),
        end: toInstant(endLocal, BERLIN),
        startLocal,
        endLocal,
        allDay: false,
        background,
    };
}

/** An all-day occurrence from its first day and the day after its last day. */
function allDay(id: string, startLocal: Day, endLocal: Day, background = false): ICalendarOccurrence {
    return {
        id,
        hid: id,
        record: { _hid: id },
        start: toInstant(`${startLocal}T00:00`, BERLIN),
        end: toInstant(`${endLocal}T00:00`, BERLIN),
        startLocal,
        endLocal,
        allDay: true,
        background,
    };
}

/** The parts of a segment a test compares. */
function view(segment: ICalendarSegment) {
    return {
        id: segment.occurrence.id,
        day: segment.day,
        startMinute: segment.startMinute,
        endMinute: segment.endMinute,
        continuesBefore: segment.continuesBefore,
        continuesAfter: segment.continuesAfter,
    };
}

/** All segments of the split in day order. */
function allSegments(segments: Record<Day, ICalendarSegment[]>, days: Day[]) {
    return days.flatMap((day) => segments[day].map(view));
}

describe("splitOccurrences for timed entries", () => {
    it("has an empty list for every shown day", () => {
        const { bars, segments } = splitOccurrences([], WEEK);
        expect(bars).toEqual([]);
        expect(Object.keys(segments)).toEqual(WEEK);
        expect(WEEK.every((day) => segments[day].length === 0)).toBe(true);
    });

    it("places a Tokyo entry at its Berlin wall time", () => {
        const record = { _hid: "Task.1", when: { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T11:00", timeZone: "Asia/Tokyo" } };
        const window = { start: new Date("2026-11-22T23:00:00.000Z"), end: new Date("2026-11-29T23:00:00.000Z") };
        const occurrences = occurrencesOf([record], { kind: "range", key: "when" }, window, BERLIN);
        const { bars, segments } = splitOccurrences(occurrences, WEEK);
        expect(bars).toEqual([]);
        expect(allSegments(segments, WEEK)).toEqual([
            { id: "Task.1", day: "2026-11-24", startMinute: 120, endMinute: 180, continuesBefore: false, continuesAfter: false },
        ]);
        expect(segments["2026-11-24"][0].occurrence).toBe(occurrences[0]);
    });

    it("cuts an entry over midnight into two segments with flags", () => {
        const { segments } = splitOccurrences([timed("Task.1", "2026-11-24T22:00", "2026-11-25T02:00")], WEEK);
        expect(allSegments(segments, WEEK)).toEqual([
            { id: "Task.1", day: "2026-11-24", startMinute: 1320, endMinute: 1440, continuesBefore: false, continuesAfter: true },
            { id: "Task.1", day: "2026-11-25", startMinute: 0, endMinute: 120, continuesBefore: true, continuesAfter: false },
        ]);
    });

    it("ends an entry at the next midnight with minute 1440 and no next segment", () => {
        const { segments } = splitOccurrences([timed("Task.1", "2026-11-24T22:00", "2026-11-25T00:00")], WEEK);
        expect(allSegments(segments, WEEK)).toEqual([
            { id: "Task.1", day: "2026-11-24", startMinute: 1320, endMinute: 1440, continuesBefore: false, continuesAfter: false },
        ]);
    });

    it("starts an entry at midnight with minute 0 and no flag before", () => {
        const { segments } = splitOccurrences([timed("Task.1", "2026-11-25T00:00", "2026-11-25T01:00")], WEEK);
        expect(allSegments(segments, WEEK)).toEqual([
            { id: "Task.1", day: "2026-11-25", startMinute: 0, endMinute: 60, continuesBefore: false, continuesAfter: false },
        ]);
    });

    it("gives a zero length entry one segment without height", () => {
        const { segments } = splitOccurrences([
            timed("Task.1", "2026-11-24T09:00", "2026-11-24T09:00"),
            timed("Task.2", "2026-11-25T00:00", "2026-11-25T00:00"),
        ], WEEK);
        expect(allSegments(segments, WEEK)).toEqual([
            { id: "Task.1", day: "2026-11-24", startMinute: 540, endMinute: 540, continuesBefore: false, continuesAfter: false },
            { id: "Task.2", day: "2026-11-25", startMinute: 0, endMinute: 0, continuesBefore: false, continuesAfter: false },
        ]);
    });

    it("counts seconds as a part of a minute", () => {
        const { segments } = splitOccurrences([timed("Task.1", "2026-11-24T09:00:30", "2026-11-24T09:10")], WEEK);
        expect(segments["2026-11-24"].map(view)[0]).toMatchObject({ startMinute: 540.5, endMinute: 550 });
    });

    it("keeps the order of the occurrences inside a day", () => {
        const { segments } = splitOccurrences([
            timed("Task.a", "2026-11-24T08:00", "2026-11-24T10:00"),
            timed("Task.b", "2026-11-24T08:00", "2026-11-24T09:00"),
            timed("Task.c", "2026-11-24T09:30", "2026-11-24T11:00"),
        ], WEEK);
        expect(segments["2026-11-24"].map((s) => s.occurrence.id)).toEqual(["Task.a", "Task.b", "Task.c"]);
    });

    it("splits background entries the same way", () => {
        const occurrence = timed("Shift.1", "2026-11-24T20:00", "2026-11-25T04:00", true);
        const { bars, segments } = splitOccurrences([occurrence], WEEK);
        expect(bars).toEqual([]);
        expect(allSegments(segments, WEEK)).toEqual([
            { id: "Shift.1", day: "2026-11-24", startMinute: 1200, endMinute: 1440, continuesBefore: false, continuesAfter: true },
            { id: "Shift.1", day: "2026-11-25", startMinute: 0, endMinute: 240, continuesBefore: true, continuesAfter: false },
        ]);
        expect(segments["2026-11-24"][0].occurrence.background).toBe(true);
    });

    it("cuts a timed background entry of 24 hours and more into day segments, never into a bar", () => {
        // a 36 hour shift keeps its times, the grid draws it as bands behind the blocks
        const shift = timed("Shift.1", "2026-11-24T20:00", "2026-11-26T08:00", true);
        const fullDay = timed("Shift.2", "2026-11-27T00:00", "2026-11-28T00:00", true);
        const { bars, segments } = splitOccurrences([shift, fullDay], WEEK);
        expect(bars).toEqual([]);
        expect(allSegments(segments, WEEK)).toEqual([
            { id: "Shift.1", day: "2026-11-24", startMinute: 1200, endMinute: 1440, continuesBefore: false, continuesAfter: true },
            { id: "Shift.1", day: "2026-11-25", startMinute: 0, endMinute: 1440, continuesBefore: true, continuesAfter: true },
            { id: "Shift.1", day: "2026-11-26", startMinute: 0, endMinute: 480, continuesBefore: true, continuesAfter: false },
            { id: "Shift.2", day: "2026-11-27", startMinute: 0, endMinute: 1440, continuesBefore: false, continuesAfter: false },
        ]);
    });

    it("cuts a long timed background entry only for the shown days", () => {
        const shift = timed("Shift.1", "2026-11-27T12:00", "2026-11-30T06:00", true);
        const { bars, segments } = splitOccurrences([shift], WORK_WEEK);
        expect(bars).toEqual([]);
        expect(allSegments(segments, WORK_WEEK)).toEqual([
            { id: "Shift.1", day: "2026-11-27", startMinute: 720, endMinute: 1440, continuesBefore: false, continuesAfter: true },
        ]);
    });
});

describe("splitOccurrences on the days of a time change (decision 12a)", () => {
    const window = { start: new Date("2026-03-01T00:00:00.000Z"), end: new Date("2026-11-01T00:00:00.000Z") };
    const time = { kind: "fields", startKey: "start", startType: "date", endKey: "end", endType: "date", defaultDuration: 60 } as const;

    it("uses wall minutes on 2026-03-29, so one real hour over the gap looks two hours long", () => {
        // 00:30Z is 01:30 CET, 01:30Z is 03:30 CEST
        const records = [{ _hid: "Task.1", start: "2026-03-29T00:30:00.000Z", end: "2026-03-29T01:30:00.000Z" }];
        const { segments } = splitOccurrences(occurrencesOf(records, time, window, BERLIN), ["2026-03-29"]);
        expect(segments["2026-03-29"].map(view)).toEqual([
            { id: "Task.1", day: "2026-03-29", startMinute: 90, endMinute: 210, continuesBefore: false, continuesAfter: false },
        ]);
    });

    it("uses wall minutes on 2026-10-25, so two real hours over the double hour look one hour long", () => {
        // 00:00Z is 02:00 CEST, 02:00Z is 03:00 CET
        const records = [{ _hid: "Task.1", start: "2026-10-25T00:00:00.000Z", end: "2026-10-25T02:00:00.000Z" }];
        const { segments } = splitOccurrences(occurrencesOf(records, time, window, BERLIN), ["2026-10-25"]);
        expect(segments["2026-10-25"].map(view)).toEqual([
            { id: "Task.1", day: "2026-10-25", startMinute: 120, endMinute: 180, continuesBefore: false, continuesAfter: false },
        ]);
    });

    it("gives no negative height when the wall end lies before the wall start on 2026-10-25", () => {
        // 00:45Z is 02:45 CEST, 01:15Z is 02:15 CET, a real half hour
        const records = [{ _hid: "Task.1", start: "2026-10-25T00:45:00.000Z", end: "2026-10-25T01:15:00.000Z" }];
        const occurrences = occurrencesOf(records, time, window, BERLIN);
        expect([occurrences[0].startLocal, occurrences[0].endLocal]).toEqual(["2026-10-25T02:45", "2026-10-25T02:15"]);
        const { bars, segments } = splitOccurrences(occurrences, ["2026-10-25"]);
        expect(bars).toEqual([]);
        expect(segments["2026-10-25"].map(view)).toEqual([
            { id: "Task.1", day: "2026-10-25", startMinute: 165, endMinute: 165, continuesBefore: false, continuesAfter: false },
        ]);
    });

    it("decides between bar and segments by the wall length, not by the real length", () => {
        // 2026-03-28 23:00 CET to 2026-03-29 23:00 CEST is 23 real hours, wall 24 hours
        const atGap = timed("Task.1", "2026-03-28T23:00", "2026-03-29T23:00");
        expect(splitOccurrences([atGap], ["2026-03-28", "2026-03-29"]).bars.map((o) => o.id)).toEqual(["Task.1"]);
        // 2026-10-24 23:00 CEST to 2026-10-25 22:00 CET is 24 real hours, wall 23 hours
        const atDouble = timed("Task.2", "2026-10-24T23:00", "2026-10-25T22:00");
        const split = splitOccurrences([atDouble], ["2026-10-24", "2026-10-25"]);
        expect(split.bars).toEqual([]);
        expect(allSegments(split.segments, ["2026-10-24", "2026-10-25"]).map((s) => [s.day, s.startMinute, s.endMinute])).toEqual([
            ["2026-10-24", 1380, 1440],
            ["2026-10-25", 0, 1320],
        ]);
    });
});

describe("splitOccurrences for bars", () => {
    it("puts an all-day entry into the bars", () => {
        const occurrence = allDay("Task.1", "2026-11-24", "2026-11-26");
        const { bars, segments } = splitOccurrences([occurrence], WEEK);
        expect(bars).toEqual([occurrence]);
        expect(allSegments(segments, WEEK)).toEqual([]);
    });

    it("keeps an all-day background entry in the bars, so the grid tints those days", () => {
        const occurrence = allDay("Holiday.1", "2026-11-24", "2026-11-26", true);
        const { bars, segments } = splitOccurrences([occurrence], WEEK);
        expect(bars).toEqual([occurrence]);
        expect(allSegments(segments, WEEK)).toEqual([]);
    });

    it("puts a timed entry of 24 hours or more into the bars", () => {
        const day = timed("Task.1", "2026-11-24T09:00", "2026-11-25T09:00");
        const shorter = timed("Task.2", "2026-11-24T09:00", "2026-11-25T08:59");
        const { bars, segments } = splitOccurrences([day, shorter], WEEK);
        expect(bars.map((o) => o.id)).toEqual(["Task.1"]);
        expect(allSegments(segments, WEEK).map((s) => [s.id, s.day])).toEqual([
            ["Task.2", "2026-11-24"],
            ["Task.2", "2026-11-25"],
        ]);
    });

    it("leaves out a bar that touches no shown day", () => {
        const { bars } = splitOccurrences([
            allDay("Task.before", "2026-11-20", "2026-11-23"),
            allDay("Task.after", "2026-11-30", "2026-12-01"),
            timed("Task.timed", "2026-11-30T00:00", "2026-12-02T00:00"),
            timed("Task.endsAtStart", "2026-11-21T00:00", "2026-11-23T00:00"),
        ], WEEK);
        expect(bars).toEqual([]);
    });

    it("keeps a bar that starts before the shown days and reaches into them", () => {
        const { bars } = splitOccurrences([
            allDay("Task.1", "2026-11-20", "2026-11-24"),
            timed("Task.2", "2026-11-21T00:00", "2026-11-23T00:30"),
        ], WEEK);
        expect(bars.map((o) => o.id)).toEqual(["Task.1", "Task.2"]);
    });
});

describe("splitOccurrences with hidden weekend days", () => {
    it("cuts only for the shown days and has no list for a hidden day", () => {
        const { segments } = splitOccurrences([
            timed("Task.fri", "2026-11-27T22:00", "2026-11-28T02:00"),
            timed("Task.sat", "2026-11-28T10:00", "2026-11-28T11:00"),
        ], WORK_WEEK);
        expect(Object.keys(segments)).toEqual(WORK_WEEK);
        expect(allSegments(segments, WORK_WEEK)).toEqual([
            { id: "Task.fri", day: "2026-11-27", startMinute: 1320, endMinute: 1440, continuesBefore: false, continuesAfter: true },
        ]);
    });

    it("drops a bar on the weekend only and keeps one over the weekend", () => {
        const days: Day[] = [...WORK_WEEK, "2026-11-30"];
        const { bars } = splitOccurrences([
            allDay("Task.weekend", "2026-11-28", "2026-11-30"),
            allDay("Task.over", "2026-11-27", "2026-12-01"),
            timed("Task.timedWeekend", "2026-11-28T08:00", "2026-11-29T20:00"),
        ], days);
        expect(bars.map((o) => o.id)).toEqual(["Task.over"]);
    });
});
