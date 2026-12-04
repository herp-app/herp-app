import { describe, expect, it } from "vitest";
import {
    dropPlaceOf,
    dropTargetOf,
    insertionIndexOf,
    type IEntryRect,
    type PlannerDragData,
    type PlannerDropData,
} from "./insertionIndex";

/**
 * @file Unit tests of where a planner drop lands, without the DOM. The index is the number of
 * entries whose middle is above the pointer (the middle-Y rule). A card over its own group lands
 * in the group, every other drop on a group lands on the day of the group. When the pointer is
 * over several targets, the group of the card wins over the day, and the day over the backlog.
 */

/** Three entries of 80 px with 20 px gaps: 0-80, 100-180, 200-280. */
const RECTS: IEntryRect[] = [{ top: 0, bottom: 80 }, { top: 100, bottom: 180 }, { top: 200, bottom: 280 }];

describe("insertionIndexOf", () => {
    it("counts the entries whose middle is above the pointer", () => {
        expect(insertionIndexOf(-10, RECTS)).toBe(0);
        expect(insertionIndexOf(39, RECTS)).toBe(0);
        expect(insertionIndexOf(41, RECTS)).toBe(1);
        expect(insertionIndexOf(139, RECTS)).toBe(1);
        expect(insertionIndexOf(141, RECTS)).toBe(2);
        expect(insertionIndexOf(241, RECTS)).toBe(3);
        expect(insertionIndexOf(900, RECTS)).toBe(3);
    });

    it("puts a pointer exactly on a middle after that entry", () => {
        expect(insertionIndexOf(40, RECTS)).toBe(1);
    });

    it("gives 0 for an empty list and the end for a pointer it cannot read", () => {
        expect(insertionIndexOf(50, [])).toBe(0);
        expect(insertionIndexOf(Number.NaN, RECTS)).toBe(3);
    });
});

const card: PlannerDragData = { type: "card", hids: ["a"], groupKey: "hp" };
const loneCard: PlannerDragData = { type: "card", hids: ["b"] };
const group: PlannerDragData = { type: "group", hids: ["c", "d"], groupKey: "hp" };
const day: PlannerDropData = { type: "day", day: "2026-11-24" };
const hpGroup: PlannerDropData = { type: "group", day: "2026-11-24", groupKey: "hp" };
const epsonGroup: PlannerDropData = { type: "group", day: "2026-11-24", groupKey: "epson" };
const backlog: PlannerDropData = { type: "backlog" };

describe("dropTargetOf", () => {
    it("takes the group of the card over its day, and the day over the backlog", () => {
        expect(dropTargetOf([day, hpGroup], card)).toBe(hpGroup);
        expect(dropTargetOf([backlog, day], card)).toBe(day);
        expect(dropTargetOf([backlog], card)).toBe(backlog);
    });

    it("takes the day for a group of another value, for a card without a group and for a dragged group", () => {
        expect(dropTargetOf([epsonGroup, day], card)).toBe(day);
        expect(dropTargetOf([hpGroup, day], loneCard)).toBe(day);
        expect(dropTargetOf([hpGroup, day], group)).toBe(day);
    });

    it("gives nothing without a target", () => {
        expect(dropTargetOf([], card)).toBeUndefined();
    });
});

describe("dropPlaceOf", () => {
    const asked: string[] = [];
    const rectsOf = (target: PlannerDropData, kind: "day" | "group" | "backlog"): IEntryRect[] => {
        asked.push(`${target.type}:${kind}`);
        return RECTS;
    };

    it("places a card on a day at the index of the pointer", () => {
        asked.length = 0;
        expect(dropPlaceOf(card, day, 150, rectsOf)).toEqual({ kind: "day", day: "2026-11-24", index: 2 });
        expect(asked).toEqual(["day:day"]);
    });

    it("places a card over its own group among the cards of the group", () => {
        asked.length = 0;
        expect(dropPlaceOf(card, hpGroup, 50, rectsOf)).toEqual({ kind: "group", day: "2026-11-24", index: 1 });
        expect(asked).toEqual(["group:group"]);
    });

    it("places a drop on another group, and a dragged group, on the day of the group", () => {
        asked.length = 0;
        expect(dropPlaceOf(card, epsonGroup, 10, rectsOf)).toEqual({ kind: "day", day: "2026-11-24", index: 0 });
        expect(dropPlaceOf(group, hpGroup, 300, rectsOf)).toEqual({ kind: "day", day: "2026-11-24", index: 3 });
        expect(asked).toEqual(["group:day", "group:day"]);
    });

    it("places a drop on the backlog among the backlog cards", () => {
        asked.length = 0;
        expect(dropPlaceOf(card, backlog, 120, rectsOf)).toEqual({ kind: "backlog", index: 1 });
        expect(asked).toEqual(["backlog:backlog"]);
    });
});
