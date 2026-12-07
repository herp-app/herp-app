import { describe, expect, it } from "vitest";
import { boxOf, hourHeightOf, minuteAt, msUntilNextMinute, nowMinuteOf, scrollTopOf, snapMinute } from "./calendarGrid";

/**
 * @file Unit tests of the pixel and minute math of the week and day grid: the height of an hour,
 * the box of an entry, the first scroll position, snapping, the minute under the pointer and the
 * line of the current time in a display zone. The zone is always a parameter, so the results are
 * the same in every process zone.
 */

describe("hourHeightOf", () => {
    it("fills the view with the hours from day start to day end", () => {
        expect(hourHeightOf(600, 7, 19)).toBe(50);
    });

    it("never goes below the minimum height", () => {
        expect(hourHeightOf(240, 0, 24)).toBe(40);
        expect(hourHeightOf(240, 0, 24, 30)).toBe(30);
    });

    it("gives the minimum height before the view has a height", () => {
        expect(hourHeightOf(0, 7, 19)).toBe(40);
    });

    it("gives the minimum height when the hours are not in order", () => {
        expect(hourHeightOf(600, 19, 7)).toBe(40);
        expect(hourHeightOf(600, 9, 9)).toBe(40);
    });
});

describe("boxOf", () => {
    it("places an entry by its minutes", () => {
        expect(boxOf(540, 630, 60)).toEqual({ top: 540, height: 90 });
        expect(boxOf(540, 630, 40)).toEqual({ top: 360, height: 60 });
    });

    it("draws a short entry at least 20 minutes high", () => {
        expect(boxOf(540, 545, 60)).toEqual({ top: 540, height: 20 });
        expect(boxOf(540, 540, 60)).toEqual({ top: 540, height: 20 });
    });

    it("takes a smaller minimum when one is given", () => {
        expect(boxOf(540, 540, 60, 10)).toEqual({ top: 540, height: 10 });
    });

    it("keeps the box inside the day at midnight", () => {
        expect(boxOf(1430, 1440, 60)).toEqual({ top: 1430, height: 10 });
        expect(boxOf(1380, 1440, 60)).toEqual({ top: 1380, height: 60 });
    });
});

describe("scrollTopOf", () => {
    it("scrolls to the day start", () => {
        expect(scrollTopOf(7, 50)).toBe(350);
        expect(scrollTopOf(0, 50)).toBe(0);
    });
});

describe("snapMinute", () => {
    it("rounds to the nearest step", () => {
        expect(snapMinute(547, 15)).toBe(540);
        expect(snapMinute(548, 15)).toBe(555);
        expect(snapMinute(552.5, 15)).toBe(555);
        expect(snapMinute(601, 5)).toBe(600);
    });

    it("stays inside the day", () => {
        expect(snapMinute(-20, 15)).toBe(0);
        expect(snapMinute(1439, 30)).toBe(1440);
        expect(snapMinute(1500, 15)).toBe(1440);
    });

    it("only rounds to whole minutes without a step", () => {
        expect(snapMinute(547.4, 0)).toBe(547);
    });
});

describe("minuteAt", () => {
    it("gives the minute at a height in the grid", () => {
        expect(minuteAt(450, 50)).toBe(540);
        expect(minuteAt(25, 50)).toBe(30);
    });

    it("stays inside the day", () => {
        expect(minuteAt(-10, 50)).toBe(0);
        expect(minuteAt(5000, 50)).toBe(1440);
    });
});

describe("nowMinuteOf", () => {
    const now = new Date("2026-11-25T08:30:00Z");

    it("gives the day and minute of now in the display zone", () => {
        expect(nowMinuteOf(now, "Europe/Berlin")).toEqual({ day: "2026-11-25", minute: 570 });
        expect(nowMinuteOf(now, "America/Los_Angeles")).toEqual({ day: "2026-11-25", minute: 30 });
        expect(nowMinuteOf(now, "Pacific/Auckland")).toEqual({ day: "2026-11-25", minute: 1290 });
        expect(nowMinuteOf(now, "UTC")).toEqual({ day: "2026-11-25", minute: 510 });
    });

    it("can give another day than UTC", () => {
        expect(nowMinuteOf(new Date("2026-11-25T23:30:00Z"), "Pacific/Auckland")).toEqual({ day: "2026-11-26", minute: 750 });
        expect(nowMinuteOf(new Date("2026-11-25T03:00:00Z"), "America/Los_Angeles")).toEqual({ day: "2026-11-24", minute: 1140 });
    });

    it("counts the seconds as a part of the minute", () => {
        expect(nowMinuteOf(new Date("2026-11-25T08:30:30Z"), "UTC")).toEqual({ day: "2026-11-25", minute: 510.5 });
    });
});

describe("msUntilNextMinute", () => {
    it("gives the milliseconds until the next full minute", () => {
        expect(msUntilNextMinute(Date.UTC(2026, 10, 25, 8, 30, 15, 250))).toBe(44750);
    });

    it("waits a whole minute on a full minute", () => {
        expect(msUntilNextMinute(Date.UTC(2026, 10, 25, 8, 30))).toBe(60000);
    });

    it("works before 1970 as well", () => {
        expect(msUntilNextMinute(-15000)).toBe(15000);
    });
});
