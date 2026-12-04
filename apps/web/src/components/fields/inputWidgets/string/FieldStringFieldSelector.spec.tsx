import type { IField, IFieldString, IFieldWidget, IValues } from "herp-types";
import { FormValidationModes } from "herp-types";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import FieldStringFieldSelector from "./FieldStringFieldSelector";

/**
 * @file Spec of the single field selector's options: it asks the hook that loads them for the
 * fields of the entity its option `entityField` names (the sibling `entity` by default), narrowed
 * to the widget option `fieldTypes` when it is set. Loading the options is mocked.
 */

const entityFieldOptions = vi.hoisted(() => ({
    hook: vi.fn((_entityField: string, _fieldPath: ReadonlyArray<string | number>, _fieldTypes?: ReadonlyArray<string>) => ({
        hasEntity: true,
        options: [{ key: "title", label: "Title" }],
    })),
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
vi.mock("./useEntityFieldOptions", () => ({ default: entityFieldOptions.hook }));

type Props = Parameters<typeof FieldStringFieldSelector>[0];

const FIELD_HID = "Field__string.6b08000000000000000000e1";
const PATH = ["sort", "field"];

function renderSelector(configuration: Record<string, unknown> = {}): void {
    const field = {
        _hid: FIELD_HID,
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "field",
        label: "Field",
        fieldType: "string",
        optional: true,
    } as IField as IFieldString;
    const widget: IFieldWidget = {
        _hid: "FieldWidget.6b08000000000000000000e2",
        type: "fieldWidget",
        widgetType: "input",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "fieldSelector",
        label: "Field",
        configuration: { _hid: "", ...configuration } as IValues,
    };
    const props = {
        _hid: FIELD_HID,
        id: FIELD_HID,
        field,
        value: "title",
        initialValue: "title",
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
    } as unknown as Props;
    render(<FieldStringFieldSelector {...props} />);
}

describe("FieldStringFieldSelector", () => {
    beforeEach(() => {
        entityFieldOptions.hook.mockClear();
    });

    it("asks for the fields of the types the widget names", () => {
        renderSelector({ entityField: "/targetEntity", fieldTypes: ["date", "number"] });
        expect(entityFieldOptions.hook).toHaveBeenLastCalledWith("/targetEntity", PATH, ["date", "number"]);
    });

    it("asks for every field of the sibling entity without options", () => {
        renderSelector();
        expect(entityFieldOptions.hook).toHaveBeenLastCalledWith("entity", PATH, undefined);
    });
});
