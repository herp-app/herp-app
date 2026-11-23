import type { ILayoutElement, ILayoutSlotData } from "herp-types";
import type { ReactNode } from "react";
import { render, screen } from "../../../test/util/test-utils";
import LayoutElement from "./LayoutElement";
import { FieldPresentationBoundary, useFieldPresentation } from "../fields/fieldPresentation";

/**
 * @file Render specs of the slot box: every box is a plain div styled by a CSS Module, no MUI box
 * (the `inline` row, the auto-fit grid of `minColumnWidth` with `--slot-min-column`, the grid by
 * columns with `--slot-columns`, the aligned stack, the plain stack without any class), and the
 * slot's presentation proposal to the fields inside it.
 */

/** Prints the field presentation a slot's content sees. */
function Probe() {
    const { labelProposal: proposal } = useFieldPresentation();
    return <span data-testid="probe">{proposal ?? "-"}</span>;
}

function renderSlot(slot: Partial<ILayoutSlotData>, content: ReactNode = <Probe />) {
    const element: ILayoutElement = { slot: { id: "main", ...slot } };
    const slotMap = new Map<string, ReactNode>([["main", content]]);
    return render(<FieldPresentationBoundary labelPlacement="left">
        <LayoutElement element={element} slotMap={slotMap} />
    </FieldPresentationBoundary>);
}

/** The slot's box: the element directly around the slot content. */
const boxOf = () => screen.getByTestId("probe").parentElement as HTMLElement;

describe("LayoutElement: slot box", () => {
    it("renders an inline slot as a wrapping row", () => {
        renderSlot({ layout: "inline", gap: "md" });
        const box = boxOf();
        expect(box.getAttribute("data-slot-layout")).toBe("inline");
        expect(box.className).not.toBe("");
    });

    it("renders a grid slot with a minimum column width as an auto-fit grid", () => {
        renderSlot({ layout: "grid", minColumnWidth: 120, columns: [{ span: 6 }, { span: 6 }] });
        const box = boxOf();
        expect(box.getAttribute("data-slot-layout")).toBe("autoGrid");
        expect(box.style.getPropertyValue("--slot-min-column")).toBe("120px");
    });

    it("renders a grid by columns as a CSS Module grid with its columns as a variable", () => {
        renderSlot({ layout: "grid", columns: [{ span: 4 }, { span: 8 }], align: "right" });
        const box = boxOf();
        expect(box.tagName).toBe("DIV");
        expect(box.getAttribute("data-slot-layout")).toBe("columns");
        expect(box.getAttribute("data-align")).toBe("right");
        expect(box.style.getPropertyValue("--slot-columns")).toBe("4fr 8fr");
        expect(box.className).not.toMatch(/Mui|css-/);
    });

    it("renders an aligned stack as a CSS Module flex column", () => {
        renderSlot({ align: "center" });
        const box = boxOf();
        expect(box.tagName).toBe("DIV");
        expect(box.getAttribute("data-slot-layout")).toBe("alignedStack");
        expect(box.getAttribute("data-align")).toBe("center");
        expect(box.className).not.toBe("");
        expect(box.className).not.toMatch(/Mui|css-/);
    });

    it("keeps the legacy plain stack a div without layout class or style, as the kit's row list", () => {
        renderSlot({});
        const box = boxOf();
        expect(box.tagName).toBe("DIV");
        // Only the FieldRowList's own class (it draws the lines between field rows), no gap or grid.
        expect(box.classList).toHaveLength(1);
        expect(box.getAttribute("style")).toBeNull();
    });
});

describe("LayoutElement: slot presentation proposal", () => {
    it("passes the host presentation through a slot without settings", () => {
        renderSlot({ layout: "grid", columns: [{ span: 12 }] });
        expect(screen.getByTestId("probe").textContent).toBe("left");
    });

    it("proposes the slot's own label placement", () => {
        renderSlot({ labelPlacement: "top" });
        expect(screen.getByTestId("probe").textContent).toBe("top");
    });

    it("proposes labels on top in an inline slot", () => {
        renderSlot({ layout: "inline" });
        expect(screen.getByTestId("probe").textContent).toBe("top");
    });

    it("lets an inline slot's own label placement win", () => {
        renderSlot({ layout: "inline", labelPlacement: "left" });
        expect(screen.getByTestId("probe").textContent).toBe("left");
    });
});
