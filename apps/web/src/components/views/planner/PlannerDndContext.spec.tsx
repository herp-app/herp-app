import type { ClientRect, DroppableContainer } from "@dnd-kit/core";
import type { ReactNode } from "react";
import type { IPlannerDndState } from "./PlannerDndContext";
import type { PlannerDragData } from "./insertionIndex";
import { afterEach, describe, expect, it, vi } from "vitest";
import { entryRectsOf, lineIndexOf, plannerCollision, withInsertLine } from "./PlannerDndContext";

/**
 * @file Unit tests of the planner drag and drop parts that need no drag: the collision picks only
 * planner targets under the pointer, the group of the dragged card before its day. The rects of a
 * list are those of its own entries without the dragged cards, a card inside a group belongs to the
 * group. The insertion line sits at the drop index, counted without the dragged entries, and only in
 * the list the place under the pointer belongs to.
 */

const rect = (left: number, top: number, width: number, height: number): ClientRect => ({ left, top, width, height, right: left + width, bottom: top + height });

function container(id: string, data: unknown): DroppableContainer {
    return { id, key: id, data: { current: data }, disabled: false, node: { current: null }, rect: { current: null } } as unknown as DroppableContainer;
}

describe("plannerCollision", () => {
    const day = container("day", { type: "day", day: "2026-11-24" });
    const hp = container("hp", { type: "group", day: "2026-11-24", groupKey: "hp" });
    const other = container("other", { type: "column" });
    const backlog = container("backlog", { type: "backlog" });
    const droppableRects = new Map([
        ["day", rect(0, 0, 300, 1000)],
        ["hp", rect(0, 100, 300, 100)],
        ["other", rect(0, 0, 1000, 1000)],
        ["backlog", rect(400, 0, 200, 1000)],
    ]);
    const collide = (drag: Record<string, unknown>, x: number, y: number) => plannerCollision({
        active: { id: "drag", data: { current: drag }, rect: { current: { initial: null, translated: null } } },
        collisionRect: rect(x, y, 10, 10),
        droppableRects,
        droppableContainers: [other, day, hp, backlog],
        pointerCoordinates: { x, y },
    }).map((collision) => collision.id);

    it("takes the group of the dragged card over its day and leaves out targets of others", () => {
        expect(collide({ type: "card", hids: ["a"], groupKey: "hp" }, 50, 150)).toEqual(["hp"]);
    });

    it("takes the day for a card of another group, a card without a group and a dragged group", () => {
        expect(collide({ type: "card", hids: ["a"], groupKey: "epson" }, 50, 150)).toEqual(["day"]);
        expect(collide({ type: "card", hids: ["a"] }, 50, 150)).toEqual(["day"]);
        expect(collide({ type: "group", hids: ["a", "b"], groupKey: "hp" }, 50, 150)).toEqual(["day"]);
    });

    it("takes the backlog under the pointer, and nothing outside the targets or for a drag of others", () => {
        expect(collide({ type: "card", hids: ["a"] }, 450, 150)).toEqual(["backlog"]);
        expect(collide({ type: "card", hids: ["a"] }, 350, 150)).toEqual([]);
        expect(collide({ type: "column" }, 50, 150)).toEqual([]);
    });
});

describe("entryRectsOf", () => {
    afterEach(() => {
        document.body.innerHTML = "";
        vi.restoreAllMocks();
    });

    /** A planner with a day that has a card, a group with two cards and a card, and a backlog with one card. */
    function planner(): HTMLElement {
        const root = document.createElement("div");
        root.innerHTML = `
            <aside data-planner-backlog=""><div data-planner-list=""><div data-planner-entry="" data-entry-hids="x" data-top="0"></div></div></aside>
            <section data-planner-day="2026-11-24"><div data-planner-list="">
                <div data-planner-entry="" data-entry-hids="a" data-top="0"></div>
                <div data-planner-group="hp" data-planner-entry="" data-entry-hids="b c" data-top="100">
                    <div data-planner-list="">
                        <div data-planner-entry="" data-entry-hids="b" data-top="130"></div>
                        <div data-planner-entry="" data-entry-hids="c" data-top="230"></div>
                    </div>
                </div>
                <span>no entry</span>
                <div data-planner-entry="" data-entry-hids="d" data-top="400"></div>
            </div></section>
            <section data-planner-day="2026-11-25"><div data-planner-list=""></div></section>`;
        document.body.appendChild(root);
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rectOf(this: HTMLElement) {
            const top = Number(this.getAttribute("data-top"));
            return { top, bottom: top + 80 } as DOMRect;
        });
        return root;
    }
    const tops = (rects: ReadonlyArray<{ top: number }>) => rects.map((item) => item.top);

    it("measures the entries of a day, a group counts once and its cards not", () => {
        const root = planner();
        expect(tops(entryRectsOf(root, { type: "day", day: "2026-11-24" }, "day", new Set()))).toEqual([0, 100, 400]);
    });

    it("leaves out the dragged cards, and a group only when all its cards are dragged", () => {
        const root = planner();
        expect(tops(entryRectsOf(root, { type: "day", day: "2026-11-24" }, "day", new Set(["a", "b"])))).toEqual([100, 400]);
        expect(tops(entryRectsOf(root, { type: "day", day: "2026-11-24" }, "day", new Set(["b", "c"])))).toEqual([0, 400]);
    });

    it("measures the cards of a group, and the cards of the backlog", () => {
        const root = planner();
        expect(tops(entryRectsOf(root, { type: "group", day: "2026-11-24", groupKey: "hp" }, "group", new Set(["c"])))).toEqual([130]);
        expect(tops(entryRectsOf(root, { type: "group", day: "2026-11-24", groupKey: "hp" }, "day", new Set()))).toEqual([0, 100, 400]);
        expect(tops(entryRectsOf(root, { type: "backlog" }, "backlog", new Set()))).toEqual([0]);
    });

    it("gives no rects for a day, a group or a planner that is not there", () => {
        const root = planner();
        expect(entryRectsOf(root, { type: "day", day: "2026-11-25" }, "day", new Set())).toEqual([]);
        expect(entryRectsOf(root, { type: "day", day: "2026-11-30" }, "day", new Set())).toEqual([]);
        expect(entryRectsOf(root, { type: "group", day: "2026-11-24", groupKey: "epson" }, "group", new Set())).toEqual([]);
        expect(entryRectsOf(null, { type: "backlog" }, "backlog", new Set())).toEqual([]);
    });
});

describe("withInsertLine", () => {
    const entry = (key: string, hids: string[] = [key]) => ({ key, hids, node: key as ReactNode });
    const entries = [entry("a"), entry("b"), entry("g", ["c", "d"]), entry("e")];

    it("puts the line before the entry at the index, counted without the dragged entries", () => {
        expect(withInsertLine(entries, 0, undefined, "|")).toEqual(["|", "a", "b", "g", "e"]);
        expect(withInsertLine(entries, 1, new Set(["a"]), "|")).toEqual(["a", "b", "|", "g", "e"]);
        expect(withInsertLine(entries, 2, new Set(["c", "d"]), "|")).toEqual(["a", "b", "g", "|", "e"]);
        expect(withInsertLine(entries, 3, new Set(["c", "d"]), "|")).toEqual(["a", "b", "g", "e", "|"]);
    });

    it("puts the line at the end for the last index and shows none without an index", () => {
        expect(withInsertLine(entries, 4, undefined, "|")).toEqual(["a", "b", "g", "e", "|"]);
        expect(withInsertLine(entries, undefined, undefined, "|")).toEqual(["a", "b", "g", "e"]);
        expect(withInsertLine([], 0, undefined, "|")).toEqual(["|"]);
    });

    it("counts a group with only some cards dragged", () => {
        expect(withInsertLine(entries, 3, new Set(["c"]), "|")).toEqual(["a", "b", "g", "|", "e"]);
    });
});

describe("lineIndexOf", () => {
    const card: PlannerDragData = { type: "card", hids: ["a"], groupKey: "hp" };
    const state = (place: IPlannerDndState["place"], drag: PlannerDragData = card): IPlannerDndState => ({ enabled: true, drag, place });

    it("gives the index only to the list of the place", () => {
        expect(lineIndexOf(state({ kind: "day", day: "2026-11-24", index: 2 }), { kind: "day", day: "2026-11-24" })).toBe(2);
        expect(lineIndexOf(state({ kind: "day", day: "2026-11-24", index: 2 }), { kind: "day", day: "2026-11-25" })).toBeUndefined();
        expect(lineIndexOf(state({ kind: "day", day: "2026-11-24", index: 2 }), { kind: "backlog" })).toBeUndefined();
        expect(lineIndexOf(state({ kind: "backlog", index: 1 }), { kind: "backlog" })).toBe(1);
        expect(lineIndexOf(state({ kind: "backlog", index: 1 }), { kind: "day", day: "2026-11-24" })).toBeUndefined();
        expect(lineIndexOf(state(undefined), { kind: "backlog" })).toBeUndefined();
    });

    it("gives a group place only to the group of the dragged card in that day", () => {
        const place = { kind: "group" as const, day: "2026-11-24", index: 1 };
        expect(lineIndexOf(state(place), { kind: "group", day: "2026-11-24", groupKey: "hp" })).toBe(1);
        expect(lineIndexOf(state(place), { kind: "group", day: "2026-11-24", groupKey: "epson" })).toBeUndefined();
        expect(lineIndexOf(state(place), { kind: "group", day: "2026-11-25", groupKey: "hp" })).toBeUndefined();
        expect(lineIndexOf(state(place), { kind: "day", day: "2026-11-24" })).toBeUndefined();
    });
});
