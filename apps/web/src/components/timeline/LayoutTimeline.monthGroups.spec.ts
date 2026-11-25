// @vitest-environment jsdom
import type { ITimelineEntry } from "herp-types";
import { describe, expect, it } from "vitest";
import { monthGroups } from "./LayoutTimeline";

/**
 * @file Spec of the timeline's month groups: the entries of one month stand under one heading. A
 * month gets a second heading only when another month lies between (it never does in a sorted feed),
 * and every group has its own key.
 */

const entry = (hid: string, ts: string): { entry: ITimelineEntry } => ({ entry: { hid, ts, source: "versions" } as unknown as ITimelineEntry });

describe("monthGroups", () => {
    it("puts the entries of one month under one heading", () => {
        const groups = monthGroups([
            entry("a", "2026-11-23T10:00:00.000Z"),
            entry("b", "2026-11-11T10:00:00.000Z"),
            entry("c", "2026-11-04T10:00:00.000Z"),
        ]);
        expect(groups).toHaveLength(1);
        expect(groups[0].items).toHaveLength(3);
        expect(groups[0].label).toContain("2026");
    });

    it("starts a new heading with a new month, in the order of the entries", () => {
        const groups = monthGroups([
            entry("a", "2026-11-23T10:00:00.000Z"),
            entry("b", "2026-11-04T10:00:00.000Z"),
            entry("c", "2026-10-15T10:00:00.000Z"),
            entry("d", "2026-10-02T10:00:00.000Z"),
            entry("e", "2025-12-15T10:00:00.000Z"),
        ]);
        expect(groups.map((group) => group.items.length)).toEqual([2, 2, 1]);
        expect(new Set(groups.map((group) => group.key)).size).toBe(3);
    });

    it("groups a collapsed run by its first entry and entries without a date together", () => {
        const collapsed = { collapsed: [{ hid: "x", ts: "2026-11-20T10:00:00.000Z", source: "versions" } as unknown as ITimelineEntry] };
        const groups = monthGroups([entry("a", "2026-11-23T10:00:00.000Z"), collapsed, entry("n1", ""), entry("n2", "")]);
        expect(groups.map((group) => group.items.length)).toEqual([2, 2]);
    });
});
