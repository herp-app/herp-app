import type { IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import {
    capacityLoadOf,
    daySums,
    fixedLimits,
    groupValueOf,
    hiddenDayCountsOf,
    layoutDay,
    limitsFromRecords,
    rankOf,
    splitByDay,
    sumOf,
    type IPlannerEntry,
} from "./plannerLayout";

/**
 * @file Unit tests of the layout of planner days. They check how records are put on the shown days
 * and the backlog, how a day orders its groups by the smallest rank and its cards by rank (no group
 * without a value), and the sums and limits per day for a capacity (several limit records on one
 * day are summed, a fixed limit holds on every day, a sum over the limit is marked). The cards on
 * hidden days of the window are counted on the last shown day before them, or on the first shown
 * day after them at the start of the window. No zone is used.
 */

const card = (hid: string, values: Record<string, unknown> = {}): IValues => ({ _hid: hid, ...values });
const dayOfText = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

/** The entries of a day in short text: a card is its hid, a group is "key[hid,hid]". */
function describeEntries(entries: ReadonlyArray<IPlannerEntry<IValues>>): string[] {
    return entries.map((entry) => entry.kind === "card"
        ? String(entry.record._hid)
        : `${entry.key}[${entry.cards.map((record) => String(record._hid)).join(",")}]`);
}

describe("rankOf", () => {
    it("gives a finite number and nothing else", () => {
        expect(rankOf(card("a", { rank: 1.5 }), "rank")).toBe(1.5);
        expect(rankOf(card("a", { rank: 0 }), "rank")).toBe(0);
        for (const value of [undefined, null, "2", Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(rankOf(card("a", { rank: value }), "rank")).toBeUndefined();
        }
    });
});

describe("splitByDay", () => {
    const days = ["2026-11-23", "2026-11-24"];

    it("puts records on their shown day and keeps their order", () => {
        const split = splitByDay([
            card("a", { day: "2026-11-24" }),
            card("b", { day: "2026-11-23" }),
            card("c", { day: "2026-11-24" }),
        ], "day", dayOfText, days);
        expect(Object.keys(split.byDay)).toEqual(days);
        expect(split.byDay["2026-11-23"].map((record) => record._hid)).toEqual(["b"]);
        expect(split.byDay["2026-11-24"].map((record) => record._hid)).toEqual(["a", "c"]);
        expect(split.backlog).toEqual([]);
    });

    it("gives every shown day a list, also an empty one", () => {
        expect(splitByDay([], "day", dayOfText, days).byDay).toEqual({ "2026-11-23": [], "2026-11-24": [] });
    });

    it("puts a record with an empty date into the backlog", () => {
        const split = splitByDay([card("a"), card("b", { day: null }), card("c", { day: "" })], "day", dayOfText, days);
        expect(split.backlog.map((record) => record._hid)).toEqual(["a", "b", "c"]);
    });

    it("drops a record on a day that is not shown, like a margin day or a hidden weekend", () => {
        const split = splitByDay([card("a", { day: "2026-11-22" }), card("b", { day: "2026-11-25" })], "day", dayOfText, days);
        expect(split.byDay).toEqual({ "2026-11-23": [], "2026-11-24": [] });
        expect(split.backlog).toEqual([]);
    });

    it("drops a record whose date can not be read, it belongs to no day and not to the backlog", () => {
        const split = splitByDay([card("a", { day: 42 })], "day", () => undefined, days);
        expect(split.backlog).toEqual([]);
    });
});

describe("hiddenDayCountsOf", () => {
    // Monday 2026-11-23 to Sunday 2026-12-06, the weekends hidden
    const mondayWindow = {
        firstDay: "2026-11-23",
        endDay: "2026-12-07",
        days: ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27",
            "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
    };

    it("counts the cards of a weekend on the friday before it", () => {
        const counts = hiddenDayCountsOf([
            card("sat", { day: "2026-11-28" }),
            card("sun", { day: "2026-11-29" }),
            card("fri", { day: "2026-11-27" }),
            card("sat2", { day: "2026-12-05" }),
        ], "day", dayOfText, mondayWindow);
        expect(counts).toEqual({ "2026-11-27": 2, "2026-12-04": 1 });
    });

    it("counts nothing without cards on hidden days", () => {
        expect(hiddenDayCountsOf([card("mon", { day: "2026-11-23" }), card("backlog")], "day", dayOfText, mondayWindow)).toEqual({});
    });

    it("leaves out cards outside the window, in the backlog and with a date that can not be read", () => {
        const counts = hiddenDayCountsOf([
            card("before", { day: "2026-11-22" }),
            card("after", { day: "2026-12-07" }),
            card("backlog"),
            card("broken", { day: 42 }),
        ], "day", dayOfText, mondayWindow);
        expect(counts).toEqual({});
    });

    it("puts the hidden days at the start of the window on the first shown day after them", () => {
        // a week from Sunday: Sunday 2026-11-22 opens the window, Saturday 2026-11-28 closes the week
        const sundayWindow = {
            firstDay: "2026-11-22",
            endDay: "2026-12-06",
            days: ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27",
                "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
        };
        const counts = hiddenDayCountsOf([
            card("sun1", { day: "2026-11-22" }),
            card("sat1", { day: "2026-11-28" }),
            card("sun2", { day: "2026-11-29" }),
            card("sat2", { day: "2026-12-05" }),
        ], "day", dayOfText, sundayWindow);
        expect(counts).toEqual({ "2026-11-23": 1, "2026-11-27": 2, "2026-12-04": 1 });
    });

    it("puts both hidden days at the start of a week from Saturday on the monday after them", () => {
        // a week from Saturday: Saturday and Sunday open the window, Friday closes the week
        const saturdayWindow = {
            firstDay: "2026-11-21",
            endDay: "2026-12-05",
            days: ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27",
                "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
        };
        const counts = hiddenDayCountsOf([
            card("sat1", { day: "2026-11-21" }),
            card("sun1", { day: "2026-11-22" }),
            card("sat2", { day: "2026-11-28" }),
            card("sun2", { day: "2026-11-29" }),
        ], "day", dayOfText, saturdayWindow);
        expect(counts).toEqual({ "2026-11-23": 2, "2026-11-27": 2 });
    });

    it("counts on no day when no day is shown", () => {
        expect(hiddenDayCountsOf([card("sat", { day: "2026-11-28" })], "day", dayOfText, { ...mondayWindow, days: [] })).toEqual({});
    });
});

describe("groupValueOf", () => {
    it("gives the text of a value", () => {
        expect(groupValueOf("epson-4p")).toBe("epson-4p");
        expect(groupValueOf(3)).toBe("3");
    });

    it("gives the hid of a reference, as hid or as loaded record", () => {
        expect(groupValueOf("Machine.ab12")).toBe("Machine.ab12");
        expect(groupValueOf({ _hid: "Machine.ab12", name: "Epson" })).toBe("Machine.ab12");
    });

    it("gives no group for an empty value", () => {
        for (const value of [undefined, null, "", {}, [], ["a"], Number.NaN]) {
            expect(groupValueOf(value)).toBeUndefined();
        }
    });
});

describe("layoutDay", () => {
    const keys = { rankKey: "rank", groupKey: "group" };

    it("orders groups by their smallest rank and cards inside by rank", () => {
        const entries = layoutDay([
            card("a4", { rank: 4, group: "A" }),
            card("a3", { rank: 3, group: "A" }),
            card("b1", { rank: 1, group: "B" }),
        ], keys);
        expect(describeEntries(entries)).toEqual(["B[b1]", "A[a3,a4]"]);
    });

    it("puts a card without a group value between the groups by its rank", () => {
        const entries = layoutDay([
            card("a3", { rank: 3, group: "A" }),
            card("x2", { rank: 2 }),
            card("y5", { rank: 5, group: "" }),
            card("b1", { rank: 1, group: "B" }),
            card("a6", { rank: 6, group: "A" }),
        ], keys);
        expect(describeEntries(entries)).toEqual(["B[b1]", "x2", "A[a3,a6]", "y5"]);
    });

    it("gives a group its key, its first value, its cards and its smallest rank", () => {
        const machine = { _hid: "Machine.ab12", name: "Epson" };
        const [group] = layoutDay([
            card("m2", { rank: 2, group: machine }),
            card("m1", { rank: 1, group: "Machine.ab12" }),
        ], keys);
        expect(group).toMatchObject({ kind: "group", key: "Machine.ab12", value: "Machine.ab12", minRank: 1 });
        expect(group.kind === "group" && group.cards.map((record) => record._hid)).toEqual(["m1", "m2"]);
    });

    it("puts cards without a rank first and keeps the load order on equal ranks", () => {
        const entries = layoutDay([
            card("r2", { rank: 2 }),
            card("p", { rank: 1 }),
            card("none1"),
            card("q", { rank: 1 }),
            card("none2", { rank: null }),
        ], keys);
        expect(describeEntries(entries)).toEqual(["none1", "none2", "p", "q", "r2"]);
    });

    it("shows only cards when the planner has no group field", () => {
        const entries = layoutDay([card("a", { rank: 2, group: "A" }), card("b", { rank: 1, group: "A" })], { rankKey: "rank" });
        expect(describeEntries(entries)).toEqual(["b", "a"]);
        expect(entries.every((entry) => entry.kind === "card")).toBe(true);
    });

    it("gives a card entry its rank", () => {
        expect(layoutDay([card("a", { rank: 7 })], keys)).toEqual([{ kind: "card", record: card("a", { rank: 7 }), rank: 7 }]);
        expect(layoutDay([card("a")], keys)).toEqual([{ kind: "card", record: card("a"), rank: undefined }]);
    });
});

describe("sums", () => {
    it("adds the numbers of a field and skips everything else", () => {
        expect(sumOf([card("a", { points: 2 }), card("b", { points: 3.5 }), card("c"), card("d", { points: "4" }), card("e", { points: Number.NaN })], "points")).toBe(5.5);
        expect(sumOf([], "points")).toBe(0);
    });

    it("gives the sum of every day", () => {
        expect(daySums({
            "2026-11-23": [card("a", { points: 2 }), card("b", { points: 3 })],
            "2026-11-24": [],
        }, "points")).toEqual({ "2026-11-23": 5, "2026-11-24": 0 });
    });
});

describe("limits", () => {
    const days = ["2026-11-23", "2026-11-24", "2026-11-25"];

    it("holds a fixed limit on every day", () => {
        expect(fixedLimits(420, days)).toEqual({ "2026-11-23": 420, "2026-11-24": 420, "2026-11-25": 420 });
    });

    it("sums several limit records of one day", () => {
        const limits = limitsFromRecords([
            card("l1", { on: "2026-11-23", value: 200 }),
            card("l2", { on: "2026-11-23", value: 220 }),
            card("l3", { on: "2026-11-24", value: 300 }),
        ], "on", dayOfText, "value", days);
        expect(limits).toEqual({ "2026-11-23": 420, "2026-11-24": 300 });
    });

    it("gives no limit to a day without a limit record, a record without a value or outside the days", () => {
        const limits = limitsFromRecords([
            card("l1", { on: "2026-11-25" }),
            card("l2", { on: "2026-11-30", value: 99 }),
            card("l3", { value: 50 }),
        ], "on", dayOfText, "value", days);
        expect(limits).toEqual({});
    });

    it("keeps a limit of 0", () => {
        expect(limitsFromRecords([card("l1", { on: "2026-11-23", value: 0 })], "on", dayOfText, "value", days)).toEqual({ "2026-11-23": 0 });
    });
});

describe("capacityLoadOf", () => {
    it("gives the share of the limit and marks a sum over it", () => {
        expect(capacityLoadOf(380, 420)).toEqual({ sum: 380, limit: 420, ratio: 380 / 420, over: false });
        expect(capacityLoadOf(420, 420)).toEqual({ sum: 420, limit: 420, ratio: 1, over: false });
        expect(capacityLoadOf(460, 420)).toEqual({ sum: 460, limit: 420, ratio: 460 / 420, over: true });
    });

    it("shows only the sum without a limit", () => {
        expect(capacityLoadOf(5, undefined)).toEqual({ sum: 5, over: false });
    });

    it("marks any sum over a limit of 0, and gives no share", () => {
        expect(capacityLoadOf(0, 0)).toEqual({ sum: 0, limit: 0, over: false });
        expect(capacityLoadOf(1, 0)).toEqual({ sum: 1, limit: 0, over: true });
    });
});
