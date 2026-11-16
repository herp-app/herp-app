import type { ILayoutRegion } from "herp-types";
import { describe, expect, it } from "vitest";
import { render } from "../../../test/util/test-utils";
import LayoutRegion from "./LayoutRegion";
import { gridTemplateColumnsOf } from "./LayoutUtils";

/**
 * @file Spec of a layout region as a grid. Each column is `minmax(0, <span>fr)`, so a long line
 * (a log line or a code block) cannot make its column wider than its share.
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
        const grid = getByText("Left").parentElement?.parentElement;
        expect(grid ? getComputedStyle(grid).gridTemplateColumns : "").toBe("minmax(0, 4fr) minmax(0, 8fr)");
    });
});
