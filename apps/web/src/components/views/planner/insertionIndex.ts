import type { Day } from "herp-times";
import type { PlannerDropPlace } from "./plannerDrop";

/**
 * @file Where a planner drop lands, without the DOM and without dnd-kit. The planner measures the
 * entries of the target and hands their rects in. The index is the number of entries whose middle
 * is above the pointer. A card over its own group lands among the cards of the group. Every other
 * drop on a group lands on the day of the group, and planDrop then puts a card of that group into
 * the group. When the pointer is over several targets, the group of the card wins over the day, and
 * the day over the backlog.
 */

/** The top and bottom of an entry on the screen, in px. */
export interface IEntryRect {
    top: number;
    bottom: number;
}

/** What a drag carries: one card, or all cards of a group in one day. */
export type PlannerDragData =
    | { type: "card"; hids: string[]; groupKey?: string }
    | { type: "group"; hids: string[]; groupKey: string };

/** What a drop target is: a day, a group inside a day, or the backlog. */
export type PlannerDropData =
    | { type: "day"; day: Day }
    | { type: "group"; day: Day; groupKey: string }
    | { type: "backlog" };

/** Which list a drop index counts in: the entries of a day, the cards of a group, or the backlog cards. */
export type PlannerDropList = "day" | "group" | "backlog";

/** The index of a drop at `pointerY` among entries in shown order. A pointer it cannot read goes to the end. */
export function insertionIndexOf(pointerY: number, rects: ReadonlyArray<IEntryRect>): number {
    if (Number.isNaN(pointerY)) return rects.length;
    const index = rects.findIndex((rect) => pointerY < (rect.top + rect.bottom) / 2);
    return index < 0 ? rects.length : index;
}

/** True when a dragged card lands in this group: only a single card of the same group value. */
function joinsGroup(drag: PlannerDragData, drop: PlannerDropData): drop is Extract<PlannerDropData, { type: "group" }> {
    return drop.type === "group" && drag.type === "card" && drag.groupKey !== undefined && drag.groupKey === drop.groupKey;
}

/** The target of a drop among the targets under the pointer: the group of the card, else a day, else the backlog. */
export function dropTargetOf(hits: ReadonlyArray<PlannerDropData>, drag: PlannerDragData): PlannerDropData | undefined {
    return hits.find((hit) => joinsGroup(drag, hit))
        ?? hits.find((hit) => hit.type === "day")
        ?? hits.find((hit) => hit.type === "backlog");
}

/**
 * The place of a drop. `rectsOf` measures the list the index counts in, without the dragged cards.
 * A group of another value, and a dragged group, count among the entries of the day.
 */
export function dropPlaceOf(
    drag: PlannerDragData,
    drop: PlannerDropData,
    pointerY: number,
    rectsOf: (target: PlannerDropData, list: PlannerDropList) => ReadonlyArray<IEntryRect>,
): PlannerDropPlace {
    if (drop.type === "backlog") return { kind: "backlog", index: insertionIndexOf(pointerY, rectsOf(drop, "backlog")) };
    if (joinsGroup(drag, drop)) return { kind: "group", day: drop.day, index: insertionIndexOf(pointerY, rectsOf(drop, "group")) };
    return { kind: "day", day: drop.day, index: insertionIndexOf(pointerY, rectsOf(drop, "day")) };
}
