import type { ILayoutRegion } from "herp-types";
import { describe, expect, it } from "vitest";
import { render } from "../../../test/util/test-utils";
import LayoutRegion from "./LayoutRegion";
import { gridTemplateColumnsOf } from "./LayoutUtils";
import { SingleColumnLayout } from "./singleColumnLayout";

/**
 * @file Spec of a layout region: a plain div styled by a CSS Module, no MUI box. As a grid each
 * column is `minmax(0, <span>fr)` (handed over as `--region-columns`), so a long line (a log line
 * or a code block) cannot make its column wider than its share; otherwise a stack. A grid of page
 * columns (regions, cards) stacks its columns when narrow; a grid of slots keeps them side by side.
 * In a narrow place that asks for one column (`SingleColumnLayout`, a small form below a field) every
 * grid, of the region and of a slot, runs one below the other.
 */

describe("LayoutRegion", () => {
    it("builds each grid column as minmax(0, span fr)", () => {
        expect(gridTemplateColumnsOf([{ span: 4 }, { span: 8 }])).toBe("minmax(0, 4fr) minmax(0, 8fr)");
    });

    it("renders a grid region with these columns", () => {
        const region: ILayoutRegion = {
            id: "root",
            layout: "grid",
            columns: [{ span: 4 }, { span: 8 }],
            elements: [{ slot: { id: "left" } }, { slot: { id: "right" } }],
        };
        const slotMap = new Map([["left", <p key="left">Left</p>], ["right", <p key="right">Right</p>]]);
        const { getByText } = render(<LayoutRegion region={region} slotMap={slotMap} />);
        const grid = getByText("Left").parentElement?.parentElement as HTMLElement;
        expect(grid.getAttribute("data-region-layout")).toBe("grid");
        expect(grid.style.getPropertyValue("--region-columns")).toBe("minmax(0, 4fr) minmax(0, 8fr)");
        expect(grid.className).not.toMatch(/Mui|css-/);
    });

    it("renders a stack region as a CSS Module flex column", () => {
        const region: ILayoutRegion = { id: "root", layout: "stack", gap: "md", elements: [{ slot: { id: "only" } }] };
        const slotMap = new Map([["only", <p key="only">Only</p>]]);
        const { getByText } = render(<LayoutRegion region={region} slotMap={slotMap} />);
        const stack = getByText("Only").parentElement?.parentElement as HTMLElement;
        expect(stack.getAttribute("data-region-layout")).toBe("stack");
        expect(stack.className).not.toBe("");
        expect(stack.className).not.toMatch(/Mui|css-/);
    });

    it("lets a grid of page columns stack when narrow, but not a grid of slots", () => {
        const columns: ILayoutRegion = {
            id: "root",
            layout: "grid",
            columns: [{ span: 8 }, { span: 4 }],
            elements: [
                { region: { id: "wide", layout: "stack", elements: [{ slot: { id: "left" } }] } },
                { region: { id: "narrow", layout: "stack", elements: [{ slot: { id: "right" } }] } },
            ],
        };
        const slots: ILayoutRegion = { id: "row", layout: "grid", columns: [{ span: 10 }, { span: 2 }], elements: [{ slot: { id: "title" } }, { slot: { id: "date" } }] };
        const slotMap = new Map([["left", <p key="l">Left</p>], ["right", <p key="r">Right</p>], ["title", <p key="t">Title</p>], ["date", <p key="d">Date</p>]]);
        const { container } = render(<><LayoutRegion region={columns} slotMap={slotMap} /><LayoutRegion region={slots} slotMap={slotMap} /></>);
        const grids = Array.from(container.querySelectorAll<HTMLElement>("[data-region-layout='grid']"));
        expect(grids.map((grid) => grid.hasAttribute("data-stacks-narrow"))).toEqual([true, false]);
    });

    it("runs every grid one below the other where one column is asked for", () => {
        const region: ILayoutRegion = {
            id: "root",
            layout: "grid",
            columns: [{ span: 8 }, { span: 4 }],
            elements: [
                { slot: { id: "address", layout: "grid", columns: [{ span: 6 }, { span: 6 }] } },
                { slot: { id: "side" } },
            ],
        };
        const slotMap = new Map([["address", <p key="a">Street</p>], ["side", <p key="s">Side</p>]]);
        const { container } = render(<SingleColumnLayout.Provider value><LayoutRegion region={region} slotMap={slotMap} /></SingleColumnLayout.Provider>);
        expect(container.querySelector("[data-region-layout='grid']")).toBeNull();
        expect(container.querySelector("[data-region-layout='stack']")).not.toBeNull();
        expect(container.querySelector("[data-slot-layout='columns']")).toBeNull();
    });

    it("keeps the gap a plain slot asks for between its placements (cards placed one below the other)", () => {
        const region: ILayoutRegion = { id: "root", layout: "stack", elements: [{ slot: { id: "side", gap: "sm" } }, { slot: { id: "fields" } }] };
        const slotMap = new Map([["side", <p key="s">Card</p>], ["fields", <p key="f">Field</p>]]);
        const { container } = render(<LayoutRegion region={region} slotMap={slotMap} />);
        const [withGap, withoutGap] = Array.from(container.querySelectorAll<HTMLElement>("[data-slot]"));
        expect(withGap.getAttribute("data-slot-layout")).toBe("stack");
        expect(withGap.className).toMatch(/sm/);
        // A slot without a gap of its own stays the plain list of field rows it was.
        expect(withoutGap.hasAttribute("data-slot-layout")).toBe(false);
    });
});
