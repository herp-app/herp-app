import type { ILayoutRegion } from "herp-types";
import { describe, expect, it } from "vitest";
import { render } from "../../../test/util/test-utils";
import LayoutRegion from "./LayoutRegion";
import { gridTemplateColumnsOf } from "./LayoutUtils";

/**
 * @file Spec of a layout region: a plain div styled by a CSS Module, no MUI box. As a grid each
 * column is `minmax(0, <span>fr)` (handed over as `--region-columns`), so a long line (a log line
 * or a code block) cannot make its column wider than its share; otherwise a stack.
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
});
