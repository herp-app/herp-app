import { render, screen } from "@testing-library/react";
import {
    DEFAULT_FIELD_DESIGN,
    FieldPresentationBoundary,
    FieldPresentationProvider,
    FieldPresentationScope,
    toLabelPlacement,
    useFieldPresentation,
} from "./fieldPresentation";

/**
 * @file Specs of the field presentation cascade: the partial provider overrides only the keys it
 * sets, the host boundary resets both axes (and the per-field keys) to the host's own values and,
 * without a field design of its own, keeps the framing of the enclosing field; a field scope sets
 * the per-field keys and resets the label proposal for its subtree.
 */

/** Prints every key of the field presentation the subtree sees. */
function Probe() {
    const { fieldDesign: design, labelProposal: proposal, labelPlacement: resolved, externalLabel: external } = useFieldPresentation();
    return <span data-testid="probe">{[design, proposal ?? "-", resolved ?? "-", external ? "external" : "own"].join("|")}</span>;
}

const seen = () => screen.getByTestId("probe").textContent;

describe("fieldPresentation", () => {
    it("starts from the system defaults", () => {
        render(<Probe />);
        expect(seen()).toBe(`${DEFAULT_FIELD_DESIGN}|-|-|own`);
    });

    it("re-provides only the axes a provider sets", () => {
        render(<FieldPresentationBoundary fieldDesign="none" labelPlacement="left">
            <FieldPresentationProvider fieldDesign="fact">
                <Probe />
            </FieldPresentationProvider>
        </FieldPresentationBoundary>);
        expect(seen()).toBe("fact|left|-|own");
    });

    it("keeps both axes when a provider sets nothing (null counts as unset)", () => {
        render(<FieldPresentationBoundary fieldDesign="box" labelPlacement="left">
            <FieldPresentationProvider fieldDesign={null} labelPlacement={null}>
                <Probe />
            </FieldPresentationProvider>
        </FieldPresentationBoundary>);
        expect(seen()).toBe("box|left|-|own");
    });

    it("lets the nearest provider win", () => {
        render(<FieldPresentationProvider fieldDesign="box" labelPlacement="left">
            <FieldPresentationProvider labelPlacement="top">
                <Probe />
            </FieldPresentationProvider>
        </FieldPresentationProvider>);
        expect(seen()).toBe("box|top|-|own");
    });

    it("resets everything at a host boundary, also the per-field keys", () => {
        render(<FieldPresentationProvider fieldDesign="fact" labelPlacement="left">
            <FieldPresentationScope labelPlacement="left" externalLabel={true} keepLabelProposal>
                <FieldPresentationBoundary>
                    <Probe />
                </FieldPresentationBoundary>
            </FieldPresentationScope>
        </FieldPresentationProvider>);
        expect(seen()).toBe(`${DEFAULT_FIELD_DESIGN}|-|-|own`);
    });

    it("opens a boundary with the host's own defaults", () => {
        render(<FieldPresentationProvider fieldDesign="fact">
            <FieldPresentationBoundary fieldDesign="none" labelPlacement="left">
                <Probe />
            </FieldPresentationBoundary>
        </FieldPresentationProvider>);
        expect(seen()).toBe("none|left|-|own");
    });

    it("keeps the enclosing field's framing at a boundary without a field design of its own", () => {
        render(<FieldPresentationScope fieldDesign="none" labelPlacement="top">
            <FieldPresentationProvider fieldDesign="fact" labelPlacement="left">
                <FieldPresentationBoundary>
                    <Probe />
                </FieldPresentationBoundary>
            </FieldPresentationProvider>
        </FieldPresentationScope>);
        expect(seen()).toBe("none|-|-|own");
    });

    it("lets a host's own field design win over the enclosing field's framing", () => {
        render(<FieldPresentationScope fieldDesign="none" labelPlacement="top">
            <FieldPresentationBoundary fieldDesign="box">
                <Probe />
            </FieldPresentationBoundary>
        </FieldPresentationScope>);
        expect(seen()).toBe("box|-|-|own");
    });

    it("sets the field's presentation in a field scope and resets the proposal for its subtree", () => {
        render(<FieldPresentationBoundary fieldDesign="box" labelPlacement="left">
            <FieldPresentationScope fieldDesign="fact" labelPlacement="top" externalLabel={true}>
                <Probe />
            </FieldPresentationScope>
        </FieldPresentationBoundary>);
        expect(seen()).toBe("fact|-|top|external");
    });

    it("keeps the framing and the external label a field scope does not set", () => {
        render(<FieldPresentationProvider fieldDesign="none">
            <FieldPresentationScope labelPlacement="left" externalLabel={true}>
                <FieldPresentationScope labelPlacement="top">
                    <Probe />
                </FieldPresentationScope>
            </FieldPresentationScope>
        </FieldPresentationProvider>);
        expect(seen()).toBe("none|-|top|external");
    });

    it("keeps the container proposal in a scope that only refines the resolved placement", () => {
        render(<FieldPresentationBoundary labelPlacement="left">
            <FieldPresentationScope labelPlacement="top" keepLabelProposal>
                <Probe />
            </FieldPresentationScope>
        </FieldPresentationBoundary>);
        expect(seen()).toBe(`${DEFAULT_FIELD_DESIGN}|left|top|own`);
    });

    it("narrows loosely typed configuration values to a label placement", () => {
        expect(toLabelPlacement("left")).toBe("left");
        expect(toLabelPlacement("top")).toBe("top");
        expect(toLabelPlacement("inherit")).toBeUndefined();
        expect(toLabelPlacement(undefined)).toBeUndefined();
        expect(toLabelPlacement(1)).toBeUndefined();
    });
});
