import { describe, expect, it } from "vitest";
import { plannerDayLabelOf, plannerRangeLabelOf } from "./plannerFormat";

/**
 * @file Tests the texts of planner days. A day is a calendar day without a zone, so its weekday and
 * date never move with the zone of the process (the specs also run under America/Los_Angeles and
 * Pacific/Auckland).
 */

describe("plannerFormat", () => {
    it("names the weekday and the date of a day in the locale", () => {
        expect(plannerDayLabelOf("2026-11-23", "en-US")).toEqual({ weekday: "Mon", date: "11/23" });
        expect(plannerDayLabelOf("2026-11-29", "de-DE")).toEqual({ weekday: "So", date: "29.11." });
    });

    it("keeps the day at the end of a year and on the day of a clock change", () => {
        expect(plannerDayLabelOf("2026-12-31", "de-DE")).toEqual({ weekday: "Do", date: "31.12." });
        expect(plannerDayLabelOf("2026-10-25", "de-DE")).toEqual({ weekday: "So", date: "25.10." });
    });

    it("gives the range of a window from its first to its last shown day", () => {
        expect(plannerRangeLabelOf("2026-11-23", "2026-12-20", "de-DE")).toBe("23.11.2026 – 20.12.2026");
        expect(plannerRangeLabelOf("2026-11-23", "2026-11-23", "en-US")).toBe("11/23/2026");
    });
});
