import type { ITimelineEntry } from "herp-types";
import { describe, expect, it } from "vitest";
import { orderedItems } from "./LayoutTimeline";

const entry = (hid: string): ITimelineEntry => ({ source: "version", hid, ts: "2026-09-16T10:00:00.000Z" } as ITimelineEntry);

describe("orderedItems", () => {
    const items = [
        { entry: entry("a") },
        { collapsed: [entry("b"), entry("c"), entry("d")] },
        { entry: entry("e") },
    ];

    it("keeps the chronological order when reading oldest-first", () => {
        expect(orderedItems(items, false)).toBe(items);
    });

    it("mirrors the list and each collapsed group when reading newest-first", () => {
        const mirrored = orderedItems(items, true);
        expect(mirrored.map((item) => "collapsed" in item ? item.collapsed.map((e) => e.hid) : item.entry.hid))
            .toEqual(["e", ["d", "c", "b"], "a"]);
        // The input stays untouched — the other order renders from the same list.
        expect(items.map((item) => "collapsed" in item ? (item.collapsed ?? []).map((e) => e.hid) : item.entry.hid))
            .toEqual(["a", ["b", "c", "d"], "e"]);
    });
});
