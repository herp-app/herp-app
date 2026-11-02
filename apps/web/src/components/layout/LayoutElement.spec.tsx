import type { ILayoutElement, ILayoutSlotData } from "herp-types";
import type { ReactNode } from "react";
import { render, screen } from "../../../test/util/test-utils";
import LayoutElement from "./LayoutElement";
import { FieldPresentationBoundary, useFieldPresentation } from "../fields/fieldPresentation";

/**
 * @file Render specs of the slot box: the new `inline` row and the auto-fit grid of `minColumnWidth`
 * (CSS Modules, `--slot-min-column`), the legacy branches (grid by columns, aligned stack, plain
 * stack) unchanged, and the slot's presentation proposal to the fields inside it.
 */

/** Prints the field presentation a slot's content sees. */
function Probe() {
    const { fieldDesign: design, labelProposal: proposal } = useFieldPresentation();
    return <span data-testid="probe">{`${design}|${proposal ?? "-"}`}</span>;
}

function renderSlot(slot: Partial<ILayoutSlotData>, content: ReactNode = <Probe />) {
    const element: ILayoutElement = { slot: { id: "main", ...slot } };
    const slotMap = new Map<string, ReactNode>([["main", content]]);
    return render(<FieldPresentationBoundary fieldDesign="none" labelPlacement="left">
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

    it("keeps the legacy grid by columns", () => {
        renderSlot({ layout: "grid", columns: [{ span: 4 }, { span: 8 }] });
        const box = boxOf();
        expect(box.getAttribute("data-slot-layout")).toBeNull();
        expect(getComputedStyle(box).display).toBe("grid");
        expect(getComputedStyle(box).gridTemplateColumns).toBe("4fr 8fr");
    });

    it("keeps the legacy aligned stack", () => {
        renderSlot({ align: "center" });
        const box = boxOf();
        expect(box.getAttribute("data-slot-layout")).toBeNull();
        expect(getComputedStyle(box).display).toBe("flex");
        expect(getComputedStyle(box).alignItems).toBe("center");
    });

    it("keeps the legacy plain stack as a bare div", () => {
        renderSlot({});
        const box = boxOf();
        expect(box.tagName).toBe("DIV");
        expect(box.getAttribute("class")).toBeNull();
        expect(box.getAttribute("style")).toBeNull();
    });
});

describe("LayoutElement: slot presentation proposal", () => {
    it("passes the host presentation through a slot without settings", () => {
        renderSlot({ layout: "grid", columns: [{ span: 12 }] });
        expect(screen.getByTestId("probe").textContent).toBe("none|left");
    });

    it("proposes the slot's own field design and label placement", () => {
        renderSlot({ fieldDesign: "fact", labelPlacement: "top" });
        expect(screen.getByTestId("probe").textContent).toBe("fact|top");
    });

    it("proposes labels on top in an inline slot", () => {
        renderSlot({ layout: "inline" });
        expect(screen.getByTestId("probe").textContent).toBe("none|top");
    });

    it("lets an inline slot's own label placement win", () => {
        renderSlot({ layout: "inline", labelPlacement: "left" });
        expect(screen.getByTestId("probe").textContent).toBe("none|left");
    });
});
