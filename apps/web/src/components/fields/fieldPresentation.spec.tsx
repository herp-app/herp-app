import { render, screen } from "@testing-library/react";
import {
    FieldPresentationBoundary,
    FieldPresentationProvider,
    FieldPresentationScope,
    toLabelPlacement,
    useFieldPresentation,
} from "./fieldPresentation";

/**
 * @file Specs of the field presentation cascade: the partial provider overrides only the label
 * placement it sets, the host boundary resets the proposal (and the per-field keys) to the host's own
 * values; a field scope sets the per-field keys and resets the label proposal for its subtree.
 */

/** Prints every key of the field presentation the subtree sees. */
function Probe() {
    const { labelProposal: proposal, labelPlacement: resolved, externalLabel: external } = useFieldPresentation();
    return <span data-testid="probe">{[proposal ?? "-", resolved ?? "-", external ? "external" : "own"].join("|")}</span>;
}

const seen = () => screen.getByTestId("probe").textContent;

describe("fieldPresentation", () => {
    it("starts from the system defaults", () => {
        render(<Probe />);
        expect(seen()).toBe(`-|-|own`);
    });

    it("re-provides only the label placement a provider sets", () => {
        render(<FieldPresentationBoundary labelPlacement="left">
            <FieldPresentationProvider>
                <Probe />
            </FieldPresentationProvider>
        </FieldPresentationBoundary>);
        expect(seen()).toBe("left|-|own");
    });

    it("keeps the label placement when a provider sets nothing (null counts as unset)", () => {
        render(<FieldPresentationBoundary labelPlacement="left">
            <FieldPresentationProvider labelPlacement={null}>
                <Probe />
            </FieldPresentationProvider>
        </FieldPresentationBoundary>);
        expect(seen()).toBe("left|-|own");
    });

    it("lets the nearest provider win", () => {
        render(<FieldPresentationProvider labelPlacement="left">
            <FieldPresentationProvider labelPlacement="top">
                <Probe />
            </FieldPresentationProvider>
        </FieldPresentationProvider>);
        expect(seen()).toBe("top|-|own");
    });

    it("resets everything at a host boundary, also the per-field keys", () => {
        render(<FieldPresentationProvider labelPlacement="left">
            <FieldPresentationScope labelPlacement="left" externalLabel={true} keepLabelProposal>
                <FieldPresentationBoundary>
                    <Probe />
                </FieldPresentationBoundary>
            </FieldPresentationScope>
        </FieldPresentationProvider>);
        expect(seen()).toBe(`-|-|own`);
    });

    it("opens a boundary with the host's own defaults", () => {
        render(<FieldPresentationProvider>
            <FieldPresentationBoundary labelPlacement="left">
                <Probe />
            </FieldPresentationBoundary>
        </FieldPresentationProvider>);
        expect(seen()).toBe("left|-|own");
    });

    it("sets the field's presentation in a field scope and resets the proposal for its subtree", () => {
        render(<FieldPresentationBoundary labelPlacement="left">
            <FieldPresentationScope labelPlacement="top" externalLabel={true}>
                <Probe />
            </FieldPresentationScope>
        </FieldPresentationBoundary>);
        expect(seen()).toBe("-|top|external");
    });

    it("keeps the external label a field scope does not set", () => {
        render(<FieldPresentationProvider>
            <FieldPresentationScope labelPlacement="left" externalLabel={true}>
                <FieldPresentationScope labelPlacement="top">
                    <Probe />
                </FieldPresentationScope>
            </FieldPresentationScope>
        </FieldPresentationProvider>);
        expect(seen()).toBe("-|top|external");
    });

    it("keeps the container proposal in a scope that only refines the resolved placement", () => {
        render(<FieldPresentationBoundary labelPlacement="left">
            <FieldPresentationScope labelPlacement="top" keepLabelProposal>
                <Probe />
            </FieldPresentationScope>
        </FieldPresentationBoundary>);
        expect(seen()).toBe(`left|top|own`);
    });

    it("narrows loosely typed configuration values to a label placement", () => {
        expect(toLabelPlacement("left")).toBe("left");
        expect(toLabelPlacement("top")).toBe("top");
        expect(toLabelPlacement("inherit")).toBeUndefined();
        expect(toLabelPlacement(undefined)).toBeUndefined();
        expect(toLabelPlacement(1)).toBeUndefined();
    });
});
