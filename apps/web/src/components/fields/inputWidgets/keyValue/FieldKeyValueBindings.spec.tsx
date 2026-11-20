import { beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import type { IBindingsInputConfiguration, IDataInputScope, IFieldExpressions, IFieldKeyValue, IFieldsInputWidgetProps, IFieldWidget, IFormState, ISchema } from "herp-types";
import { FormValidationModes } from "herp-types";
import type { IBindingUnitState } from "./bindings/bindingStructure";
import { calculationSchema } from "./bindings/bindingFixtures";
import FieldKeyValueBindings from "./FieldKeyValueBindings";

/**
 * @file Render specs of the core bindings widget: it reads the stored map into rows labelled by
 * their target (a binding by position whose block has an id by now included), hands every row's
 * pill picker the form's scope narrowed by the widget's own configuration (the dataInputScope
 * forwarding rule), writes changed and removed bindings the way a keyValue update needs them, and
 * picks a target by a click on the form's field (`data-field-path`) without swallowing clicks on
 * its own controls or binding one field twice.
 */

interface CapturedDataInput {
    value?: string;
    scope?: IDataInputScope;
    expressions?: IFieldExpressions;
    acceptData: { fieldType?: string };
    onChange?: (value: string) => void;
}

const host = vi.hoisted(() => ({
    schema: {} as ISchema,
    units: [] as Array<IBindingUnitState>,
    inputs: [] as Array<CapturedDataInput>,
}));

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));
vi.mock("../../../forms/fieldsLayer/OutlinedFieldset", () => ({
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../../forms/formContext/FormContext", () => ({
    useFormSchema: () => host.schema,
}));
vi.mock("./bindings/useBindingUnits", () => ({
    useBindingUnits: () => host.units,
}));
vi.mock("../../dataInputField/DataInput", () => ({
    default: (props: CapturedDataInput) => {
        host.inputs.push(props);
        return <div data-testid="data-input">{props.value}</div>;
    },
}));

const WIDTH = "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width";
const HEIGHT = "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.height";
const MATERIAL = "Item.bbbbbbbbbbbbbbbbbbbbbbbb/material.material";
const STORED = {
    _hid: "KeyValue.6aa7cd3c53cff15fc88f67a6",
    [WIDTH]: "{{context(hostContext:/attributes/breite)}}",
    [MATERIAL]: "{{context(hostContext:/variant)}}",
};

type Props = IFieldsInputWidgetProps<Record<string, unknown>, IFieldKeyValue, IFieldWidget<IBindingsInputConfiguration>>;

interface RenderOptions {
    formScope?: IDataInputScope;
    value?: Record<string, unknown>;
    /** Render the widget inside a form: its own field wrapper next to a few fields of the target structure. */
    inForm?: boolean;
}

function renderWidget(configuration: Partial<IBindingsInputConfiguration>, { formScope, value = STORED, inForm = false }: RenderOptions = {}) {
    const onChange = vi.fn();
    const formConfiguration: IFormState["formConfiguration"] = { mode: FormValidationModes.edit, ...(formScope ? { dataInputScope: formScope } : {}) };
    const widget = { _hid: "FieldWidget.x", type: "fieldWidget", bundle: "b", name: "bindings", label: "Bindings", widgetType: "FieldWidgetType.6adbdc9282f4ab741b4cd837", configuration: { _hid: "", ...configuration } } as IFieldWidget<IBindingsInputConfiguration>;
    const props = {
        _hid: "Field__keyValue.templateBindings",
        id: "Field__keyValue.templateBindings",
        field: calculationSchema.templateBindings as IFieldKeyValue,
        path: ["templateBindings"],
        schemaPath: ["templateBindings"],
        value,
        initialValue: value,
        touched: false,
        changed: false,
        error: null,
        errorShow: false,
        edits: [],
        focus: [],
        excluded: false,
        widget,
        onChange,
        onBlur: () => undefined,
        onFocus: () => undefined,
        formConfiguration,
    } satisfies Props;
    const widgetElement = <FieldKeyValueBindings {...props} />;
    // Field.tsx wraps every rendered field in `data-field-path`, the bindings field's own included.
    render(inForm
        ? (
            <div>
                <div data-field-path="calculationBlocks">
                    <div data-field-path="calculationBlocks.0.title">Group title</div>
                    <div data-field-path="calculationBlocks.0.blocks.0">
                        <div data-field-path="calculationBlocks.0.blocks.0.size">
                            <div data-field-path="calculationBlocks.0.blocks.0.size.width">Width of block 1.1</div>
                            <div data-field-path="calculationBlocks.0.blocks.0.size.height">Height of block 1.1</div>
                        </div>
                    </div>
                </div>
                <div data-field-path="templateBindings">{widgetElement}</div>
            </div>
        )
        : widgetElement);
    return onChange;
}

const PICK_HINT = "Click a field of the target structure in the form. Escape cancels.";

function pickButtons(): Array<HTMLElement> {
    return screen.getAllByRole("button", { name: "Pick the field in the form" });
}

const CALCULATOR: Partial<IBindingsInputConfiguration> = { targetField: "calculationBlocks.blocks", dataInputScope: { contextKeys: ["hostContext"], pillTypes: ["context"] } };

describe("FieldKeyValueBindings", () => {
    beforeEach(() => {
        host.schema = calculationSchema;
        host.units = [
            { path: "calculationBlocks.0.blocks.0", itemPath: "calculationBlocks.0.blocks.0", indices: [0, 0], itemId: "Item.aaaaaaaaaaaaaaaaaaaaaaaa", blockKey: "size" },
            { path: "calculationBlocks.0.blocks.1", itemPath: "calculationBlocks.0.blocks.1", indices: [0, 1], itemId: "Item.bbbbbbbbbbbbbbbbbbbbbbbb", blockKey: "material" },
        ];
        host.inputs = [];
    });

    it("shows each stored binding with its target and expression", () => {
        renderWidget(CALCULATOR);
        expect(screen.getByDisplayValue("#1.1 Size · Width")).toBeTruthy();
        expect(screen.getByDisplayValue("#1.2 Material · Material")).toBeTruthy();
        expect(screen.getAllByTestId("data-input").map((element) => element.textContent)).toEqual([STORED[WIDTH], STORED[MATERIAL]]);
    });

    it("hands every picker the form's scope narrowed by the widget's configuration", () => {
        renderWidget(CALCULATOR, { formScope: { excludeContextKeys: [/^formValues$/] } });
        const scopes = host.inputs.map((input) => input.scope);
        expect(scopes.length).toBeGreaterThanOrEqual(2);
        for (const scope of scopes) {
            expect((scope?.contextKeys ?? []).some((re) => re.test("hostContext"))).toBe(true);
            expect((scope?.contextKeys ?? []).some((re) => re.test("currentUser"))).toBe(false);
            expect((scope?.excludeContextKeys ?? []).some((re) => re.test("formValues"))).toBe(true);
            expect(scope?.pillTypes).toEqual(["context"]);
        }
    });

    it("forwards the form's scope unchanged when the widget configures none", () => {
        const formScope: IDataInputScope = { contextKeys: [/^hostContext$/, /^currentUser$/] };
        renderWidget({ targetField: "calculationBlocks.blocks" }, { formScope });
        expect(host.inputs[0]?.scope).toEqual(formScope);
    });

    it("gives the picker the field's allowed expressions and every context type", () => {
        renderWidget(CALCULATOR);
        expect(host.inputs[0]?.expressions).toEqual({ mode: "store", allowed: ["context"] });
        expect(host.inputs[0]?.acceptData.fieldType).toBe("unknown");
    });

    it("writes a changed expression without the picker's placeholder, keeping the other bindings", () => {
        const onChange = renderWidget(CALCULATOR);
        act(() => host.inputs[0]?.onChange?.("{{context(hostContext:/attributes.hoehe;defaultValue:Could not resolve hostContext:/attributes.hoehe )}}"));
        expect(onChange).toHaveBeenLastCalledWith({ [WIDTH]: "{{context(hostContext:/attributes.hoehe;)}}", [MATERIAL]: STORED[MATERIAL] }, ["templateBindings"]);
    });

    it("writes nothing when the editor hands back the stored expression in its own spelling", () => {
        const onChange = renderWidget(CALCULATOR);
        act(() => host.inputs[0]?.onChange?.("{{context(hostContext:/attributes/breite;)}}"));
        expect(onChange).not.toHaveBeenCalled();
    });

    it("sends a removed binding as null", () => {
        const onChange = renderWidget(CALCULATOR);
        fireEvent.click(screen.getAllByRole("button", { name: "Remove binding" })[0]);
        expect(onChange).toHaveBeenLastCalledWith({ [WIDTH]: null, [MATERIAL]: STORED[MATERIAL] }, ["templateBindings"]);
    });

    it("keeps a binding whose block is gone, marked as missing, so it can be removed", () => {
        host.units = [host.units[1]];
        renderWidget(CALCULATOR);
        expect(screen.getByDisplayValue(`${WIDTH} (missing)`)).toBeTruthy();
    });

    it("shows a binding by position whose block has an id by now as that field, bound by position", () => {
        renderWidget(CALCULATOR, { value: { "0.0/size.width": STORED[WIDTH] } });
        expect(screen.getByDisplayValue("#1.1 Size · Width")).toBeTruthy();
        expect(screen.getByText("Bound by position: reordering the list moves this binding.")).toBeTruthy();
        expect(screen.queryByDisplayValue(/missing/)).toBeNull();
    });

    it("lists a binding by position next to its field by id, which rebinds it by id", () => {
        const onChange = renderWidget(CALCULATOR, { value: { "0.0/size.height": STORED[WIDTH] } });
        fireEvent.click(screen.getByRole("button", { name: "Open" }));
        expect(screen.getAllByRole("option").slice(0, 3).map((option) => option.textContent)).toEqual(["Width", "Height (by position)", "Height"]);
        fireEvent.click(screen.getByRole("option", { name: "Height" }));
        expect(onChange).toHaveBeenLastCalledWith({ "0.0/size.height": null, [HEIGHT]: STORED[WIDTH] }, ["templateBindings"]);
    });

    it("asks for the target structure while the widget has none configured", () => {
        renderWidget({});
        expect(screen.getByText("Set the target structure field in the widget configuration.")).toBeTruthy();
    });

    describe("pick mode", () => {
        it("takes the clicked field of the form as the row's target", () => {
            const onChange = renderWidget(CALCULATOR, { inForm: true });
            fireEvent.click(pickButtons()[0]);
            expect(screen.getByText(PICK_HINT)).toBeTruthy();
            fireEvent.click(screen.getByText("Height of block 1.1"));
            expect(onChange).toHaveBeenLastCalledWith({ [WIDTH]: null, [HEIGHT]: STORED[WIDTH], [MATERIAL]: STORED[MATERIAL] }, ["templateBindings"]);
            expect(screen.queryByText(PICK_HINT)).toBeNull();
        });

        it("leaves pick mode on a second click on the row's toggle, without a warning", () => {
            renderWidget(CALCULATOR, { inForm: true });
            fireEvent.click(pickButtons()[0]);
            expect(screen.getByText(PICK_HINT)).toBeTruthy();
            fireEvent.click(pickButtons()[0]);
            expect(screen.queryByText(PICK_HINT)).toBeNull();
            expect(screen.queryByText("Only a bindable field of the target structure can be picked.")).toBeNull();
        });

        it("keeps the widget's own controls working while picking", () => {
            renderWidget(CALCULATOR, { inForm: true });
            fireEvent.click(pickButtons()[0]);
            fireEvent.click(screen.getByRole("button", { name: "Add binding" }));
            expect(screen.getAllByTestId("data-input")).toHaveLength(3);
        });

        it("warns about a field outside the target structure and keeps picking", () => {
            const onChange = renderWidget(CALCULATOR, { inForm: true });
            fireEvent.click(pickButtons()[0]);
            fireEvent.click(screen.getByText("Group title"));
            expect(screen.getByText("Only a bindable field of the target structure can be picked.")).toBeTruthy();
            expect(screen.getByText(PICK_HINT)).toBeTruthy();
            expect(onChange).not.toHaveBeenCalled();
        });

        it("refuses a field another row already binds and keeps both bindings", () => {
            const onChange = renderWidget(CALCULATOR, { inForm: true });
            fireEvent.click(pickButtons()[1]);
            fireEvent.click(screen.getByText("Width of block 1.1"));
            expect(onChange).not.toHaveBeenCalled();
            expect(screen.getByText("This field is already bound in another row.")).toBeTruthy();
            expect(screen.getByDisplayValue("#1.1 Size · Width")).toBeTruthy();
            expect(screen.getByDisplayValue("#1.2 Material · Material")).toBeTruthy();
        });

        it("counts a binding by position and one by id of the same field as one target", () => {
            const onChange = renderWidget(CALCULATOR, { inForm: true, value: { "0.0/size.width": STORED[WIDTH], [MATERIAL]: STORED[MATERIAL] } });
            fireEvent.click(pickButtons()[1]);
            fireEvent.click(screen.getByText("Width of block 1.1"));
            expect(onChange).not.toHaveBeenCalled();
            expect(screen.getByText("This field is already bound in another row.")).toBeTruthy();
        });

        it("ends when the picking row is removed", () => {
            renderWidget(CALCULATOR, { inForm: true });
            fireEvent.click(pickButtons()[0]);
            fireEvent.click(screen.getAllByRole("button", { name: "Remove binding" })[0]);
            expect(screen.queryByText(PICK_HINT)).toBeNull();
        });

        it("cancels with Escape", () => {
            const onChange = renderWidget(CALCULATOR, { inForm: true });
            fireEvent.click(pickButtons()[0]);
            fireEvent.keyDown(document, { key: "Escape" });
            expect(screen.queryByText(PICK_HINT)).toBeNull();
            fireEvent.click(screen.getByText("Height of block 1.1"));
            expect(onChange).not.toHaveBeenCalled();
        });
    });
});
