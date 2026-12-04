import type { IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { dateOnDay, planDrop, ranksAt, renumber, type IPlanDropInput } from "./plannerDrop";

/**
 * @file Unit tests of a planner drop. They check the ranks at a drop place (midpoint, ends, a whole
 * group spread over a gap, and "number again" for a missing, equal or inverted neighbour instead of
 * an error), the new numbering that writes only changed ranks, the new date of a card (a dateOnly
 * day, a date that keeps its local time in the tenant zone over a clock change, the start of the
 * day for a card from the backlog) and the writes of whole drops: one write for a card, the backlog
 * with an empty date and no pin, the neighbours inside the group of the card, a group drag and no
 * write for a drop on the own place. All zones are parameters, so test:tz runs this spec also in
 * America/Los_Angeles and Pacific/Auckland with the same results.
 */

const keys = { dateKey: "plannedDate", rankKey: "planRank", pinKey: "planPinned", groupKey: "group" };
const card = (hid: string, rank?: number | null) => ({ hid, rank });
const record = (hid: string, values: Record<string, unknown> = {}): IValues => ({ _hid: hid, ...values });
const DAY = "2026-11-24";

const dropOf = (input: Partial<IPlanDropInput<IValues>> & Pick<IPlanDropInput<IValues>, "dragged" | "target" | "place">) =>
    planDrop<IValues>({ keys, fieldType: "dateOnly", zone: "Europe/Berlin", ...input });

describe("ranksAt", () => {
    it("takes the midpoint between two cards", () => {
        expect(ranksAt([card("a", 1), card("b", 2)], 1)).toEqual([1.5]);
    });

    it("appends and prepends one step, and starts an empty list at one step", () => {
        expect(ranksAt([card("a", 1), card("b", 2)], 2)).toEqual([3]);
        expect(ranksAt([card("a", 3)], 0)).toEqual([2]);
        expect(ranksAt([], 0)).toEqual([1]);
        expect(ranksAt([], 0, 1, 10)).toEqual([10]);
    });

    it("clamps an index outside the list", () => {
        expect(ranksAt([card("a", 1)], 9)).toEqual([2]);
        expect(ranksAt([card("a", 3)], -2)).toEqual([2]);
    });

    it("asks to number again when a neighbour has no rank", () => {
        expect(ranksAt([card("a"), card("b", 2)], 1)).toBeUndefined();
        expect(ranksAt([card("a", 1), card("b", null)], 1)).toBeUndefined();
        expect(ranksAt([card("a")], 1)).toBeUndefined();
        expect(ranksAt([card("a")], 0)).toBeUndefined();
    });

    it("asks to number again for equal or inverted neighbours instead of throwing", () => {
        expect(ranksAt([card("a", 5), card("b", 2)], 1)).toBeUndefined();
        expect(ranksAt([card("a", 2), card("b", 2)], 1)).toBeUndefined();
        expect(ranksAt([card("a", 5), card("b", 2)], 1, 3)).toBeUndefined();
    });

    it("asks to number again when the gap is used up", () => {
        expect(ranksAt([card("a", 1), card("b", 1 + Number.EPSILON)], 1)).toBeUndefined();
        expect(ranksAt([card("a", 1), card("b", 1 + 2 * Number.EPSILON)], 1, 3)).toBeUndefined();
    });

    it("spreads a group over a gap, rising and inside it", () => {
        expect(ranksAt([card("a", 1), card("b", 2)], 1, 3)).toEqual([1.25, 1.5, 1.75]);
        expect(ranksAt([card("a", 1)], 1, 2)).toEqual([2, 3]);
        expect(ranksAt([card("a", 3)], 0, 2)).toEqual([1, 2]);
        expect(ranksAt([card("a", 1)], 0, 2)).toEqual([0.25, 0.5]);
        expect(ranksAt([], 0, 3)).toEqual([1, 2, 3]);
    });

    it("gives nothing for no card", () => {
        expect(ranksAt([card("a", 1)], 1, 0)).toEqual([]);
        expect(ranksAt([card("a", 1), card("b", 2)], 1, 0)).toEqual([]);
    });
});

describe("renumber", () => {
    it("numbers in steps and gives only the changed ranks", () => {
        expect(renumber([card("a", 1), card("x"), card("b", 2)])).toEqual([{ hid: "x", rank: 2 }, { hid: "b", rank: 3 }]);
        expect(renumber([card("a", 1), card("b", 2)])).toEqual([]);
        expect(renumber([card("a", 1), card("b", 1)], 5)).toEqual([{ hid: "a", rank: 5 }, { hid: "b", rank: 10 }]);
    });
});

describe("dateOnDay", () => {
    it("takes the day for a dateOnly field", () => {
        expect(dateOnDay("2026-11-20", DAY, "dateOnly", "Europe/Berlin")).toBe(DAY);
        expect(dateOnDay(undefined, DAY, "dateOnly", "Europe/Berlin")).toBe(DAY);
    });

    it("keeps the time of day in the tenant zone for a date field", () => {
        // 07:30 Berlin (06:30 UTC) on the 20th moves to 07:30 Berlin on the 24th
        expect(dateOnDay("2026-11-20T06:30:00.000Z", DAY, "date", "Europe/Berlin")).toBe("2026-11-24T06:30:00.000Z");
    });

    it("keeps the seconds and milliseconds", () => {
        expect(dateOnDay("2026-11-20T06:30:15.250Z", DAY, "date", "Europe/Berlin")).toBe("2026-11-24T06:30:15.250Z");
    });

    it("keeps the local time over a clock change", () => {
        // 14:30 Berlin in summer (12:30 UTC) moves to 14:30 Berlin in winter (13:30 UTC)
        expect(dateOnDay("2026-10-20T12:30:00.000Z", "2026-10-26", "date", "Europe/Berlin")).toBe("2026-10-26T13:30:00.000Z");
        // and back to summer time in spring
        expect(dateOnDay("2026-03-20T13:30:00.000Z", "2026-03-30", "date", "Europe/Berlin")).toBe("2026-03-30T12:30:00.000Z");
    });

    it("keeps the local day of a late time that is another day in UTC", () => {
        // 23:30 Auckland on the 20th is 10:30 UTC on the 20th, on the 24th it is 10:30 UTC on the 24th
        expect(dateOnDay("2026-11-20T10:30:00.000Z", DAY, "date", "Pacific/Auckland")).toBe("2026-11-24T10:30:00.000Z");
        // 20:00 Los Angeles on the 20th is 04:00 UTC on the 21st
        expect(dateOnDay("2026-11-21T04:00:00.000Z", DAY, "date", "America/Los_Angeles")).toBe("2026-11-25T04:00:00.000Z");
    });

    it("starts a card without a date at midnight of the tenant zone", () => {
        expect(dateOnDay(undefined, DAY, "date", "Europe/Berlin")).toBe("2026-11-23T23:00:00.000Z");
        expect(dateOnDay(null, DAY, "date", "Pacific/Auckland")).toBe("2026-11-23T11:00:00.000Z");
        expect(dateOnDay("", DAY, "date", "Europe/Berlin")).toBe("2026-11-23T23:00:00.000Z");
    });

    it("keeps the value of a date that is already on the day, also in the repeated hour of a clock change", () => {
        // on 2026-10-25 Berlin shows 02:00-03:00 twice, 01:30 UTC is 02:30 in the second run
        expect(dateOnDay("2026-10-25T01:30:00.000Z", "2026-10-25", "date", "Europe/Berlin")).toBe("2026-10-25T01:30:00.000Z");
        expect(dateOnDay("2026-10-25T00:30:00.000Z", "2026-10-25", "date", "Europe/Berlin")).toBe("2026-10-25T00:30:00.000Z");
    });

    it("starts a card with an unreadable date at midnight of the tenant zone", () => {
        expect(dateOnDay("soon", DAY, "date", "Europe/Berlin")).toBe("2026-11-23T23:00:00.000Z");
    });
});

describe("planDrop on a day", () => {
    it("writes exactly one update for a card dropped between two cards of another day", () => {
        const writes = dropOf({
            dragged: [record("x", { plannedDate: "2026-11-20", planRank: 7 })],
            target: [record("a", { plannedDate: DAY, planRank: 1 }), record("b", { plannedDate: DAY, planRank: 2 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: DAY, planPinned: true, planRank: 1.5 } }]);
    });

    it("finds the neighbours in rank order, not in the order of the target list", () => {
        const writes = dropOf({
            dragged: [record("x", { plannedDate: "2026-11-20", planRank: 7 })],
            target: [record("b", { planRank: 2 }), record("a", { planRank: 1 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: DAY, planPinned: true, planRank: 1.5 } }]);
    });

    it("keeps the rank when it already fits the drop place", () => {
        const writes = dropOf({
            dragged: [record("x", { plannedDate: "2026-11-20", planRank: 1.2 })],
            target: [record("a", { planRank: 1 }), record("b", { planRank: 2 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: DAY, planPinned: true } }]);
    });

    it("gives a new rank when the current rank equals a neighbour", () => {
        const writes = dropOf({
            dragged: [record("x", { plannedDate: "2026-11-20", planRank: 1 })],
            target: [record("a", { planRank: 1 }), record("b", { planRank: 2 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: DAY, planPinned: true, planRank: 1.5 } }]);
    });

    it("gives a dragged group with equal ranks new rising ranks", () => {
        const writes = dropOf({
            dragged: [record("g1", { group: "G", planRank: 1 }), record("g2", { group: "G", planRank: 1 })],
            target: [],
            place: { kind: "day", day: DAY, index: 0 },
        });
        expect(writes.map((write) => [write.hid, write.patch.planRank])).toEqual([["g1", undefined], ["g2", 2]]);
    });

    it("reorders inside the same day, the dragged card left out of the neighbours", () => {
        const a = record("a", { plannedDate: DAY, planRank: 1, planPinned: true });
        const writes = dropOf({
            dragged: [a],
            target: [a, record("b", { plannedDate: DAY, planRank: 2 }), record("c", { plannedDate: DAY, planRank: 3 })],
            place: { kind: "day", day: DAY, index: 2 },
        });
        expect(writes).toEqual([{ hid: "a", patch: { planRank: 4 } }]);
    });

    it("writes nothing for a pinned card dropped on its own place", () => {
        const b = record("b", { plannedDate: DAY, planRank: 2, planPinned: true });
        const writes = dropOf({
            dragged: [b],
            target: [record("a", { plannedDate: DAY, planRank: 1 }), b, record("c", { plannedDate: DAY, planRank: 3 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes).toEqual([]);
    });

    it("only pins a card that was not pinned when it is dropped on its own place", () => {
        const b = record("b", { plannedDate: DAY, planRank: 2 });
        const writes = dropOf({
            dragged: [b],
            target: [record("a", { planRank: 1 }), b],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes).toEqual([{ hid: "b", patch: { planPinned: true } }]);
    });

    it("leaves the pin out when the planner has no pin field", () => {
        const writes = dropOf({
            keys: { dateKey: "plannedDate", rankKey: "planRank" },
            dragged: [record("x")],
            target: [],
            place: { kind: "day", day: DAY, index: 0 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: DAY, planRank: 1 } }]);
    });

    it("keeps the local time of a date field and gives a card from the backlog the start of the day", () => {
        const writes = dropOf({
            fieldType: "date",
            dragged: [record("x", { plannedDate: "2026-10-20T12:30:00.000Z", planRank: 5 })],
            target: [],
            place: { kind: "day", day: "2026-10-26", index: 0 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: "2026-10-26T13:30:00.000Z", planPinned: true } }]);
        const fromBacklog = dropOf({
            fieldType: "date",
            dragged: [record("y", { planRank: 5 })],
            target: [],
            place: { kind: "day", day: DAY, index: 0 },
        });
        expect(fromBacklog).toEqual([{ hid: "y", patch: { plannedDate: "2026-11-23T23:00:00.000Z", planPinned: true } }]);
    });

    it("writes no date for a date field that moves inside its own day", () => {
        const a = record("a", { plannedDate: "2026-11-24T08:00:00.000Z", planRank: 1, planPinned: true });
        const writes = dropOf({
            fieldType: "date",
            dragged: [a],
            target: [a, record("b", { planRank: 2 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes).toEqual([{ hid: "a", patch: { planRank: 3 } }]);
    });

    it("writes no date for a card in the repeated hour of a clock change that moves inside its own day", () => {
        const fallBack = "2026-10-25";
        const x = record("x", { plannedDate: "2026-10-25T01:30:00.000Z", planRank: 1, planPinned: true });
        const writes = dropOf({
            fieldType: "date",
            dragged: [x],
            target: [x, record("b", { plannedDate: "2026-10-25T08:00:00.000Z", planRank: 2 })],
            place: { kind: "day", day: fallBack, index: 1 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { planRank: 3 } }]);
    });

    it("numbers the day again when the gap is used up and writes only the changed ranks", () => {
        const writes = dropOf({
            dragged: [record("x")],
            target: [record("a", { planRank: 1 }), record("b", { planRank: 1 + Number.EPSILON }), record("c", { planRank: 3 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes).toEqual([
            { hid: "x", patch: { plannedDate: DAY, planPinned: true, planRank: 2 } },
            { hid: "b", patch: { planRank: 3 } },
            { hid: "c", patch: { planRank: 4 } },
        ]);
    });

    it("numbers the day again for equal neighbours or a neighbour without a rank", () => {
        const equal = dropOf({
            dragged: [record("x")],
            target: [record("a", { planRank: 2 }), record("b", { planRank: 2 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(equal).toEqual([
            { hid: "x", patch: { plannedDate: DAY, planPinned: true, planRank: 2 } },
            { hid: "a", patch: { planRank: 1 } },
            { hid: "b", patch: { planRank: 3 } },
        ]);
        const unranked = dropOf({
            dragged: [record("x")],
            target: [record("a"), record("b", { planRank: 2 })],
            place: { kind: "day", day: DAY, index: 0 },
        });
        expect(unranked).toEqual([
            { hid: "x", patch: { plannedDate: DAY, planPinned: true, planRank: 1 } },
            { hid: "a", patch: { planRank: 2 } },
            { hid: "b", patch: { planRank: 3 } },
        ]);
    });

    it("does not keep the rank of a dragged card when its neighbours can not be ranked", () => {
        // the current rank 5 would show the card after b, not between a and b
        const unranked = dropOf({
            dragged: [record("x", { plannedDate: "2026-11-20", planRank: 5 })],
            target: [record("a"), record("b", { planRank: 2 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(unranked).toEqual([
            { hid: "x", patch: { plannedDate: DAY, planPinned: true, planRank: 2 } },
            { hid: "a", patch: { planRank: 1 } },
            { hid: "b", patch: { planRank: 3 } },
        ]);
        const equal = dropOf({
            dragged: [record("x", { plannedDate: "2026-11-20", planRank: 5 })],
            target: [record("a", { planRank: 2 }), record("b", { planRank: 2 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(equal).toEqual([
            { hid: "x", patch: { plannedDate: DAY, planPinned: true, planRank: 2 } },
            { hid: "a", patch: { planRank: 1 } },
            { hid: "b", patch: { planRank: 3 } },
        ]);
    });

    it("clamps a drop place outside the day", () => {
        const writes = dropOf({
            dragged: [record("x")],
            target: [record("a", { planRank: 1 })],
            place: { kind: "day", day: DAY, index: 9 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: DAY, planPinned: true, planRank: 2 } }]);
    });

    it("writes nothing without a dragged card", () => {
        expect(dropOf({ dragged: [], target: [record("a", { planRank: 1 })], place: { kind: "day", day: DAY, index: 0 } })).toEqual([]);
    });
});

describe("planDrop with groups", () => {
    // the day shows B[b1], x2, A[a3,a5]
    const day = [
        record("a3", { group: "A", planRank: 3 }),
        record("a5", { group: "A", planRank: 5 }),
        record("b1", { group: "B", planRank: 1 }),
        record("x2", { planRank: 2 }),
    ];

    it("places a card between the cards of its own group", () => {
        const writes = dropOf({
            dragged: [record("n", { group: "A" })],
            target: day,
            place: { kind: "group", day: DAY, index: 1 },
        });
        expect(writes).toEqual([{ hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 4 } }]);
    });

    it("keeps the group in its place when a card goes to the start of the group", () => {
        // above the entry before the group (x2), below the first card of the group
        const writes = dropOf({
            dragged: [record("n", { group: "A" })],
            target: day,
            place: { kind: "group", day: DAY, index: 0 },
        });
        expect(writes).toEqual([{ hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 2.5 } }]);
    });

    it("steps up behind the last card of the group, even when other entries have higher ranks", () => {
        const writes = dropOf({
            dragged: [record("n", { group: "B" })],
            target: day,
            place: { kind: "group", day: DAY, index: 1 },
        });
        expect(writes).toEqual([{ hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 2 } }]);
    });

    it("places a card without a group between the entries of the day by their smallest ranks", () => {
        const writes = dropOf({
            dragged: [record("n")],
            target: day,
            place: { kind: "day", day: DAY, index: 2 },
        });
        // between x2 and the group A with its smallest rank 3
        expect(writes).toEqual([{ hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 2.5 } }]);
    });

    it("lets a card join its group when the day has it, at the start or the end by the drop place", () => {
        const before = dropOf({
            dragged: [record("n", { group: "A" })],
            target: day,
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(before).toEqual([{ hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 2.5 } }]);
        const onTheGroup = dropOf({
            dragged: [record("n", { group: "A" })],
            target: day,
            place: { kind: "day", day: DAY, index: 2 },
        });
        expect(onTheGroup).toEqual(before);
        const after = dropOf({
            dragged: [record("n", { group: "A" })],
            target: day,
            place: { kind: "day", day: DAY, index: 3 },
        });
        expect(after).toEqual([{ hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 6 } }]);
    });

    it("places a card of a group the day does not have as a new entry of the day", () => {
        const writes = dropOf({
            dragged: [record("n", { group: "C" })],
            target: day,
            place: { kind: "group", day: DAY, index: 0 },
        });
        // a group the day does not have: the end of the day
        expect(writes).toEqual([{ hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 4 } }]);
        const between = dropOf({
            dragged: [record("n", { group: "C" })],
            target: day,
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(between).toEqual([{ hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 1.5 } }]);
    });

    it("gives a dragged group rising ranks from the drop place, one write per card", () => {
        const writes = dropOf({
            dragged: [record("g1", { group: "G" }), record("g2", { group: "G" })],
            target: [record("a", { planRank: 1 }), record("b", { planRank: 2 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes.map((write) => [write.hid, write.patch.planRank])).toEqual([["g1", 1 + 1 / 3], ["g2", 1 + 2 / 3]]);
        expect(writes.every((write) => write.patch.plannedDate === DAY && write.patch.planPinned === true)).toBe(true);
    });

    it("moves a group inside its own day without the group as its own neighbour", () => {
        const g1 = record("g1", { group: "G", planRank: 1 });
        const g2 = record("g2", { group: "G", planRank: 1.5 });
        const writes = dropOf({
            dragged: [g1, g2],
            target: [g1, g2, record("a", { planRank: 2 }), record("b", { planRank: 3 })],
            place: { kind: "day", day: DAY, index: 1 },
        });
        expect(writes.map((write) => [write.hid, write.patch])).toEqual([
            ["g1", { plannedDate: DAY, planPinned: true, planRank: 2 + 1 / 3 }],
            ["g2", { plannedDate: DAY, planPinned: true, planRank: 2 + 2 / 3 }],
        ]);
    });

    it("clamps a group place past the end of the group to its end", () => {
        // rank 7 already fits behind a5, so it stays and nothing is numbered again
        const writes = dropOf({
            dragged: [record("n", { group: "A", plannedDate: "2026-11-20", planRank: 7 })],
            target: day,
            place: { kind: "group", day: DAY, index: 9 },
        });
        expect(writes).toEqual([{ hid: "n", patch: { plannedDate: DAY, planPinned: true } }]);
    });

    it("numbers the whole day again in the shown order when a group has no gap left", () => {
        const writes = dropOf({
            dragged: [record("n", { group: "A" })],
            target: [
                record("b1", { group: "B", planRank: 1 }),
                record("a2", { group: "A", planRank: 2 }),
                record("a2b", { group: "A", planRank: 2 }),
            ],
            place: { kind: "group", day: DAY, index: 1 },
        });
        expect(writes).toEqual([
            { hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 3 } },
            { hid: "a2b", patch: { planRank: 4 } },
        ]);
    });
});

describe("planDrop numbering a day with groups again", () => {
    it("puts a new entry behind all cards of the groups before it", () => {
        // the day shows A[a1,a1b], y2, x2 (equal ranks keep the load order), the card goes between y2 and x2
        const writes = dropOf({
            dragged: [record("n")],
            target: [
                record("y2", { planRank: 2 }),
                record("a1", { group: "A", planRank: 1 }),
                record("x2", { planRank: 2 }),
                record("a1b", { group: "A", planRank: 1.5 }),
            ],
            place: { kind: "day", day: DAY, index: 2 },
        });
        expect(writes).toEqual([
            { hid: "n", patch: { plannedDate: DAY, planPinned: true, planRank: 4 } },
            { hid: "a1b", patch: { planRank: 2 } },
            { hid: "y2", patch: { planRank: 3 } },
            { hid: "x2", patch: { planRank: 5 } },
        ]);
    });
});

describe("planDrop into the backlog", () => {
    it("finds the backlog neighbours in rank order", () => {
        const writes = dropOf({
            dragged: [record("x", { plannedDate: DAY, planPinned: true })],
            target: [record("q", { planRank: 2 }), record("p", { planRank: 1 })],
            place: { kind: "backlog", index: 1 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: null, planPinned: false, planRank: 1.5 } }]);
        const renumbered = dropOf({
            dragged: [record("x", { plannedDate: DAY, planPinned: true })],
            target: [record("r", { planRank: 3 }), record("p", { planRank: 1 }), record("q", { planRank: 1 })],
            place: { kind: "backlog", index: 1 },
        });
        expect(renumbered).toEqual([
            { hid: "x", patch: { plannedDate: null, planPinned: false, planRank: 2 } },
            { hid: "q", patch: { planRank: 3 } },
            { hid: "r", patch: { planRank: 4 } },
        ]);
    });

    it("empties the date and the pin and ranks between the neighbours", () => {
        const writes = dropOf({
            dragged: [record("x", { plannedDate: "2026-11-20", planRank: 7, planPinned: true })],
            target: [record("p", { planRank: 1 }), record("q", { planRank: 2 })],
            place: { kind: "backlog", index: 0 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: null, planPinned: false, planRank: 0.5 } }]);
    });

    it("keeps the rank when the backlog has its own sort", () => {
        const writes = dropOf({
            backlogByRank: false,
            dragged: [record("x", { plannedDate: "2026-11-20", planRank: 7, planPinned: true })],
            target: [record("p", { planRank: 1 }), record("q", { planRank: 1 })],
            place: { kind: "backlog", index: 1 },
        });
        expect(writes).toEqual([{ hid: "x", patch: { plannedDate: null, planPinned: false } }]);
    });

    it("numbers the loaded backlog again when the gap is used up", () => {
        const writes = dropOf({
            dragged: [record("x", { plannedDate: DAY, planPinned: true })],
            target: [record("p", { planRank: 1 }), record("q", { planRank: 1 })],
            place: { kind: "backlog", index: 1 },
        });
        expect(writes).toEqual([
            { hid: "x", patch: { plannedDate: null, planPinned: false, planRank: 2 } },
            { hid: "q", patch: { planRank: 3 } },
        ]);
    });

    it("writes nothing for a backlog card dropped on its own place in the backlog", () => {
        const p = record("p", { planRank: 1 });
        expect(dropOf({ dragged: [p], target: [p, record("q", { planRank: 2 })], place: { kind: "backlog", index: 0 } })).toEqual([]);
    });
});
