import type { IField, IFieldWidget, ILayoutSlotMapping, ISchema, LabelPlacement, LayoutField } from "herp-types";
import { FormValidationModes } from "herp-types";
import { vi } from "vitest";
import { render, screen } from "../../../../test/util/test-utils";
import Form from "../Form";

/**
 * @file Render specs of the label placement of form inputs: a `left` proposal (here from the
 * placement mapping) puts a FieldStringDefault into a label row whose `<label>` names the input
 * while the widget drops its own label; an input widget that cannot drop its label keeps it on top,
 * even when its widget instance asks for `left`.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

const title: IField = { _hid: "Field__string.6526b7e0f1c2a3b4c5d6e721", type: "field", bundle: BUNDLE, fieldType: "string", label: "title", name: "title" };
// A percentage input is still MUI and cannot drop its own label.
const amount: IField = { _hid: "Field__percentage.6526b7e0f1c2a3b4c5d6e722", type: "field", bundle: BUNDLE, fieldType: "percentage", label: "amount", name: "amount", optional: true };
const schema: ISchema = { title, amount };

/** A percentage input widget instance asking for a left label. */
const leftNumberWidget: IFieldWidget = {
    _hid: "FieldWidget.6ae796182adee2564774d7b2",
    type: "fieldWidget",
    bundle: BUNDLE,
    name: "leftNumber",
    label: "leftNumber",
    widgetType: "FieldWidgetType.6a8dfe2b95f86ef2632e99ca",
    configuration: { _hid: "", labelPlacement: "left" },
};

/** One slot holding both fields, each placement proposing `placement`; `amountWidget` overrides
 *  the amount placement's input widget. */
function layouts(placement: LabelPlacement | null, amountWidget?: IFieldWidget): LayoutField {
    const slot = (field: IField): ILayoutSlotMapping => ({
        slotId: "main",
        element: { field: { fieldReference: field._hid } },
        labelPlacement: placement,
        ...(field === amount && amountWidget ? { widget: amountWidget } : {}),
    });
    return [{
        layout: {
            _hid: "Layout.6526b7e0f1c2a3b4c5d6e723",
            type: "layout",
            bundle: BUNDLE,
            name: "probe",
            label: "probe",
            root: { id: "root", layout: "stack", elements: [{ slot: { id: "main" } }] },
        },
        slots: [slot(title), slot(amount)],
    }];
}

function renderForm(placement: LabelPlacement | null, amountWidget?: IFieldWidget) {
    return render(<Form
        hid="probe"
        name="probe"
        schema={schema}
        layouts={layouts(placement, amountWidget)}
        values={{ _hid: "", title: "Hello", amount: 3 }}
        configuration={{ mode: FormValidationModes.edit }}
    />);
}

describe("Field: label placement", () => {
    it("draws a left label row for a string input, labelling it without a second label", async () => {
        const { container } = renderForm("left");
        const input = await screen.findByLabelText(/^title/) as HTMLInputElement;
        expect(input.value).toBe("Hello");

        const row = input.closest("[data-field-label-row]");
        expect(row).toBeTruthy();
        const labels = Array.from(container.querySelectorAll("label")).filter((label) => label.textContent?.startsWith("title"));
        // Only the row's label, tied to the input; the widget renders none of its own.
        expect(labels).toHaveLength(1);
        expect(row?.contains(labels[0])).toBe(true);
        expect(labels[0].htmlFor).toBe(input.id);
        // Required mark on the row's label.
        expect(labels[0].textContent).toContain("*");
    });

    it("keeps the label on top for an input widget that cannot drop its own", async () => {
        const { container } = renderForm("left");
        await screen.findByLabelText(/^title/);
        // One row only: the string field's; the number input keeps its own label.
        expect(container.querySelectorAll("[data-field-label-row]")).toHaveLength(1);
        const amountInput = await screen.findByLabelText(/^amount/);
        expect(amountInput.closest("[data-field-label-row]")).toBeNull();
    });

    it("keeps the label on top for such a widget even when its instance asks for left", async () => {
        const { container } = renderForm(null, leftNumberWidget);
        const amountInput = await screen.findByLabelText(/^amount/);
        expect(amountInput.closest("[data-field-label-row]")).toBeNull();
        expect(container.querySelectorAll("[data-field-label-row]")).toHaveLength(0);
        const labels = Array.from(container.querySelectorAll("label")).filter((label) => label.textContent?.startsWith("amount"));
        expect(labels).toHaveLength(1);
    });

    it("renders no row without a proposal", async () => {
        const { container } = renderForm(null);
        const input = await screen.findByLabelText(/^title/);
        expect(input.closest("[data-field-label-row]")).toBeNull();
        expect(container.querySelectorAll("[data-field-label-row]")).toHaveLength(0);
    });
});
