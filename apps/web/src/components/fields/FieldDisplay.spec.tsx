import type { IField, IFieldWidget, ISchema, IValues } from "herp-types";
import { vi } from "vitest";
import { render } from "../../../test/util/test-utils";
import FieldDisplay from "./FieldDisplay";
import Display from "../displays/Display";
import { FieldPresentationBoundary, FieldPresentationProvider } from "./fieldPresentation";

/**
 * @file Render specs of the display field presentation cascade: framing (host boundary < slot
 * provider < placement `display.fieldDesign`) and label placement (host < slot/placement proposal <
 * widget type < instance setting), host boundaries of embedded Displays, nested
 * multiple items (inherit framing, not the label placement) and document widgets (always top).
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
/** Core display widget type of a string field (`FieldStringDefault`). */
const STRING_DISPLAY_TYPE = "FieldWidgetType.6278f377f8755779ff3fbb85";

const stringField = (name: string, hex: string): IField => ({
    _hid: `Field__string.${hex}`, type: "field", bundle: BUNDLE, fieldType: "string", label: name, name, optional: true,
});

const title = stringField("title", "6526b7e0f1c2a3b4c5d6e711");

const numbers = {
    _hid: "Field__multiple.6526b7e0f1c2a3b4c5d6e712",
    type: "field",
    bundle: BUNDLE,
    fieldType: "multiple",
    label: "numbers",
    name: "numbers",
    optional: true,
    items: { _hid: "Field__number.6526b7e0f1c2a3b4c5d6e713", type: "field", bundle: BUNDLE, fieldType: "number", label: "number", name: "number", optional: true },
} as IField;

const address = {
    _hid: "Field__document.6526b7e0f1c2a3b4c5d6e714",
    type: "field",
    bundle: BUNDLE,
    fieldType: "document",
    label: "address",
    name: "address",
    optional: true,
    fields: { city: stringField("city", "6526b7e0f1c2a3b4c5d6e715") },
} as IField;

/** A display config without any placement override. */
const NO_DISPLAY = { _hid: "" };

const boxes = (container: HTMLElement) => container.querySelectorAll("[data-field-box]").length;
const labelRows = (container: HTMLElement) => container.querySelectorAll("[data-field-label-row]").length;

describe("FieldDisplay: field design cascade", () => {
    it("takes the host boundary's design", () => {
        const { container } = render(<FieldPresentationBoundary fieldDesign="none">
            <FieldDisplay display={NO_DISPLAY} field={title} value="Hello" />
        </FieldPresentationBoundary>);
        expect(boxes(container)).toBe(0);
    });

    it("lets a slot provider win over the host", () => {
        const { container } = render(<FieldPresentationBoundary fieldDesign="none">
            <FieldPresentationProvider fieldDesign="box">
                <FieldDisplay display={NO_DISPLAY} field={title} value="Hello" />
            </FieldPresentationProvider>
        </FieldPresentationBoundary>);
        expect(boxes(container)).toBe(1);
    });

    it("lets the placement override in `display` win over the slot", () => {
        const { container } = render(<FieldPresentationBoundary fieldDesign="box">
            <FieldPresentationProvider fieldDesign="box">
                <FieldDisplay field={title} value="Hello" display={{ _hid: "", fieldDesign: "none" }} />
            </FieldPresentationProvider>
        </FieldPresentationBoundary>);
        expect(boxes(container)).toBe(0);
    });

    it("hands the design down to a multiple's items", () => {
        const { container } = render(<FieldPresentationBoundary fieldDesign="box">
            <FieldDisplay display={NO_DISPLAY} field={numbers} value={[1, 2]} />
        </FieldPresentationBoundary>);
        // The multiple itself plus its two items.
        expect(boxes(container)).toBe(3);
    });
});

describe("FieldDisplay: label placement", () => {
    it("places labels on top without any proposal", () => {
        const { container, getByText } = render(<FieldDisplay display={NO_DISPLAY} field={title} value="Hello" />);
        expect(labelRows(container)).toBe(0);
        expect(getByText("title")).toBeTruthy();
    });

    it("places the label on the left under a host proposal", () => {
        const { container, getByText } = render(<FieldPresentationBoundary labelPlacement="left">
            <FieldDisplay display={NO_DISPLAY} field={title} value="Hello" />
        </FieldPresentationBoundary>);
        expect(labelRows(container)).toBe(1);
        expect(getByText("title").closest("[data-field-label-row]")).toBeTruthy();
    });

    it("lets a slot or placement proposal win over the host", () => {
        const { container } = render(<FieldPresentationBoundary labelPlacement="left">
            <FieldPresentationProvider labelPlacement="top">
                <FieldDisplay display={NO_DISPLAY} field={title} value="Hello" />
            </FieldPresentationProvider>
        </FieldPresentationBoundary>);
        expect(labelRows(container)).toBe(0);
    });

    it("lets the widget instance's setting win over every proposal", () => {
        const widget = { _hid: "FieldWidget.6526b7e0f1c2a3b4c5d6e716", widgetType: STRING_DISPLAY_TYPE, configuration: { labelPlacement: "top" } } as unknown as IFieldWidget;
        const { container } = render(<FieldPresentationProvider labelPlacement="left">
            <FieldDisplay display={NO_DISPLAY} field={title} value="Hello" widget={widget} />
        </FieldPresentationProvider>);
        expect(labelRows(container)).toBe(0);
    });

    it("places a boxed value's label on the left under a left proposal", () => {
        const { container } = render(<FieldPresentationBoundary fieldDesign="box" labelPlacement="left">
            <FieldDisplay display={NO_DISPLAY} field={title} value="Hello" />
        </FieldPresentationBoundary>);
        expect(boxes(container)).toBe(1);
        expect(labelRows(container)).toBe(1);
    });

    it("does not hand a left placement down to a multiple's items", () => {
        const { container } = render(<FieldPresentationBoundary labelPlacement="left">
            <FieldDisplay display={NO_DISPLAY} field={numbers} value={[1, 2]} />
        </FieldPresentationBoundary>);
        // Only the multiple's own label sits in a row.
        expect(labelRows(container)).toBe(1);
    });

    it("keeps a document widget's label on top under a left proposal; its sub-fields follow the proposal", () => {
        const { container, getByText } = render(<FieldPresentationBoundary labelPlacement="left">
            <FieldDisplay display={NO_DISPLAY} field={address} value={{ city: "Berlin" }} />
        </FieldPresentationBoundary>);
        expect(getByText("Berlin")).toBeTruthy();
        // One left row: the sub-field "city"; the document's own label is not a left row.
        const rows = container.querySelectorAll("[data-field-label-row]");
        expect(rows.length).toBe(1);
        expect(rows[0]?.textContent).toContain("city");
        expect(rows[0]?.textContent).not.toContain("address");
    });
});

describe("Display: host boundary", () => {
    const schema: ISchema = { title };
    const values: IValues = { _hid: "Content__test.6526b7e0f1c2a3b4c5d6e717", title: "Hello" };

    it("does not inherit the presentation of an enclosing host", () => {
        const { container } = render(<FieldPresentationBoundary fieldDesign="none" labelPlacement="left">
            <Display schema={schema} values={values} />
        </FieldPresentationBoundary>);
        // Its own default (box when labelled) and the system's label placement (top).
        expect(boxes(container)).toBe(1);
        expect(labelRows(container)).toBe(0);
    });

    it("provides its own host defaults", () => {
        const { container } = render(<Display schema={schema} values={values} defaultLabelPlacement="left" />);
        expect(labelRows(container)).toBe(1);
    });

    it("frames by its own default field design", () => {
        const { container } = render(<Display schema={schema} values={values} defaultFieldDesign="none" />);
        expect(boxes(container)).toBe(0);
    });
});
