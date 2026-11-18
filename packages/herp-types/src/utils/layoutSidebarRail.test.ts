import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { freeSidebarRailSectionId, layoutSlotRegion, layoutTreeSlotIds, sidebarRailSlotIds, sidebarRailViolations } from "./layoutSidebarRail.js";
import { defaultSidebarRail } from "../ILayout.js";
import type { ILayoutElement, ILayoutRegion } from "../ILayout.js";

/**
 * @file Specs of the sidebar rail helpers: the section ids as slot ids (also of a disabled rail),
 * the slot region with the rail slots in front, the tree's slot ids through every block kind, the
 * rule (empty, duplicate, id of a tree slot) and the free section id.
 */

const region = (id: string, elements: ILayoutElement[] = []): ILayoutRegion => ({ id, layout: "stack", elements });
const slot = (id: string): ILayoutElement => ({ slot: { id } });

describe("sidebar rail helpers", () => {
    const root = region("root", [
        slot("main"),
        { fieldset: { id: "f", props: { label: "F", region: region("r1", [slot("inner")]) } } },
        { tabs: { id: "t", props: { tabs: [{ id: "a", label: "A", region: region("r2", [slot("tab-a")]) }] } } },
    ]);

    it("lists the section ids, also of a disabled rail", () => {
        assert.deepEqual(sidebarRailSlotIds(undefined), []);
        assert.deepEqual(sidebarRailSlotIds(defaultSidebarRail(false)), ["timeline"]);
    });

    it("walks the slots of every block kind", () => {
        assert.deepEqual(layoutTreeSlotIds(root), ["main", "inner", "tab-a"]);
    });

    it("puts the rail slots in front of the root's elements and keeps a rail-less root as it is", () => {
        assert.equal(layoutSlotRegion(root, undefined), root);
        const withRail = layoutSlotRegion(root, defaultSidebarRail());
        assert.deepEqual(withRail.elements[0], { slot: { id: "timeline" } });
        assert.equal(withRail.elements.length, root.elements.length + 1);
        assert.equal(root.elements.length, 3);
    });

    it("reports empty, repeated and tree-slot section ids", () => {
        assert.deepEqual(sidebarRailViolations(root, defaultSidebarRail()), []);
        const violations = sidebarRailViolations(root, {
            enabled: true,
            sections: [{ id: "a", label: "A" }, { id: "", label: "B" }, { id: "a", label: "C" }, { id: "inner", label: "D" }],
        });
        assert.deepEqual(violations.map((v) => [v.path[2], v.reason]), [[1, "empty"], [2, "duplicate"], [3, "slot"]]);
    });

    it("finds a free section id", () => {
        assert.equal(freeSidebarRailSectionId(root, undefined), "rail-section");
        assert.equal(freeSidebarRailSectionId(root, { sections: [{ id: "rail-section", label: "A" }] }), "rail-section-2");
        assert.equal(freeSidebarRailSectionId(root, undefined, "main"), "main-2");
    });
});
