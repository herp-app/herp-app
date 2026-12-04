import type { IField, IFieldMultiple, IFieldWidget, IValues } from "herp-types";
import { FormValidationModes } from "herp-types";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import FieldMultipleFieldSelector from "./FieldMultipleFieldSelector";

/**
 * @file Spec of the multiple field selector's typed paths: with the widget option `paths` a typed
 * path becomes a key on Enter (the record keys `_label` and `_hid` too), without it nothing typed
 * is added, and a path with a reserved segment is refused. Picking from the list works in both modes, and a text that was not entered
 * is gone after leaving the field. The widget option `fieldTypes` is handed to the hook that loads
 * the options.
 */

/** The hook that loads the options: the entity is chosen and has these fields; loading it is not under test. */
const entityFieldOptions = vi.hoisted(() => ({
    hook: vi.fn((_entityField: string, _fieldPath: ReadonlyArray<string | number>, _fieldTypes?: ReadonlyArray<string>) => ({
        hasEntity: true,
        options: [
            { key: "title", label: "Title" },
            { key: "customer", label: "Customer" },
        ],
    })),
}));

const formActions = vi.hoisted(() => ({
    addValueToMultiple: vi.fn(),
    removeValueFromMultiple: vi.fn(),
    touched: vi.fn(),
}));

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));
vi.mock("../../../forms/fieldsLayer/FieldEditedUsersDefault", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("../../../forms/fieldsLayer/FieldFocusingUsers", () => ({ default: () => null }));
vi.mock("../../../forms/formContext/FormContext", () => ({
    useFormActions: () => formActions,
}));
vi.mock("./useEntityFieldOptions", () => ({ default: entityFieldOptions.hook }));

type Props = Parameters<typeof FieldMultipleFieldSelector>[0];

const FIELD_HID = "Field__multiple.6afc200fe8f371822fb9e6f3";
const PATH = ["outputFields"];

/** The selector of a list field `Output Fields` that holds `value`, with or without typed paths. */
function renderSelector(paths: boolean | undefined, value: string[] = [], fieldTypes?: string[]): HTMLInputElement {
    const field = {
        _hid: FIELD_HID,
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "outputFields",
        label: "Output Fields",
        fieldType: "multiple",
        optional: true,
    } as IField as IFieldMultiple;
    const configuration: IValues = { _hid: "", entityField: "/targetEntity", ...(paths !== undefined ? { paths } : {}), ...(fieldTypes ? { fieldTypes } : {}) };
    const widget: IFieldWidget = {
        _hid: "FieldWidget.6afc200f4a97188b20f9f615",
        type: "fieldWidget",
        widgetType: "input",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "fieldPathsSelector",
        label: "Field paths",
        configuration,
    };
    const props = {
        _hid: FIELD_HID,
        id: FIELD_HID,
        field,
        value,
        initialValue: value,
        path: PATH,
        schemaPath: PATH,
        touched: false,
        changed: false,
        error: "",
        errorShow: false,
        edits: [],
        focus: [],
        excluded: false,
        onChange: () => undefined,
        onBlur: () => undefined,
        onFocus: () => undefined,
        widget,
        formConfiguration: { mode: FormValidationModes.edit },
    } as Props;
    render(<FieldMultipleFieldSelector {...props} />);
    return screen.getByRole("combobox") as HTMLInputElement;
}

/** Types a text into the selector and presses Enter. */
function typeAndEnter(input: HTMLInputElement, text: string): void {
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: "Enter" });
}

describe("FieldMultipleFieldSelector", () => {
    beforeEach(() => {
        formActions.addValueToMultiple.mockClear();
        formActions.removeValueFromMultiple.mockClear();
        formActions.touched.mockClear();
    });

    it("asks for the fields of the types the widget names", () => {
        renderSelector(false, [], ["string", "reference"]);
        expect(entityFieldOptions.hook).toHaveBeenLastCalledWith("/targetEntity", PATH, ["string", "reference"]);
    });

    it("asks for every field without the option", () => {
        renderSelector(false);
        expect(entityFieldOptions.hook).toHaveBeenLastCalledWith("/targetEntity", PATH, undefined);
    });

    it("adds a typed path on Enter when the widget takes paths", () => {
        typeAndEnter(renderSelector(true), "customer._label");
        expect(formActions.addValueToMultiple).toHaveBeenCalledTimes(1);
        expect(formActions.addValueToMultiple).toHaveBeenCalledWith({ schemaPath: PATH, fieldPath: PATH, value: "customer._label" });
        expect(formActions.removeValueFromMultiple).not.toHaveBeenCalled();
    });

    it.each(["_label", "_hid"])("adds the record key %s on Enter when the widget takes paths", (typed) => {
        typeAndEnter(renderSelector(true), typed);
        expect(formActions.addValueToMultiple).toHaveBeenCalledTimes(1);
        expect(formActions.addValueToMultiple).toHaveBeenCalledWith({ schemaPath: PATH, fieldPath: PATH, value: typed });
    });

    it.each<[string, boolean | undefined]>([
        ["has paths switched off", false],
        ["says nothing about paths", undefined],
    ])("adds nothing typed when the widget %s", (_what, paths) => {
        typeAndEnter(renderSelector(paths), "customer._label");
        expect(formActions.addValueToMultiple).not.toHaveBeenCalled();
    });

    it.each(["customer.__proto__", "customer.constructor.name", "customer.toString", "unknown._label", "customer..name"])(
        "refuses the typed path %s and keeps what is picked",
        (typed) => {
            typeAndEnter(renderSelector(true, ["title"]), typed);
            expect(formActions.addValueToMultiple).not.toHaveBeenCalled();
            expect(formActions.removeValueFromMultiple).not.toHaveBeenCalled();
        },
    );

    it("does not keep an unfinished text after leaving the field", () => {
        const input = renderSelector(true);
        fireEvent.focus(input);
        fireEvent.change(input, { target: { value: "customer._la" } });
        fireEvent.blur(input);
        expect(input.value).toBe("");
        expect(formActions.addValueToMultiple).not.toHaveBeenCalled();
    });

    it("does not add a typed path a second time", () => {
        typeAndEnter(renderSelector(true, ["customer._label"]), "customer._label");
        expect(formActions.addValueToMultiple).not.toHaveBeenCalled();
        expect(formActions.removeValueFromMultiple).not.toHaveBeenCalled();
    });

    it.each<[string, boolean]>([
        ["with paths", true],
        ["without paths", false],
    ])("still adds a field picked from the list, %s", (_what, paths) => {
        const input = renderSelector(paths);
        fireEvent.mouseDown(input);
        fireEvent.click(screen.getByText("Customer"));
        expect(formActions.addValueToMultiple).toHaveBeenCalledWith({ schemaPath: PATH, fieldPath: PATH, value: "customer" });
    });
});
