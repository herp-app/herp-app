import type { IField, IFieldBoolean, IFieldWidget } from "herp-types";
import { FormValidationModes } from "herp-types";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "../../../../../test/util/test-utils";
import FieldBooleanDefault from "./FieldBooleanDefault";

/**
 * @file Spec of what the default boolean switch (herp-ui Switch, named by the field label) shows. A
 * value that is not there (undefined) shows on only for a real boolean `true` default; an
 * unresolved `{{…}}` default, an empty text or any other non-boolean default shows off, because an
 * "on" would show a value that is not a boolean `true` the form sends. A value cleared on purpose
 * (null) shows off,
 * and a stored value shows as stored, whatever the default.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

type Props = Parameters<typeof FieldBooleanDefault>[0];

const FIELD_HID = "Field__boolean.6ad000000000000000000051";

const WIDGET: IFieldWidget = {
    _hid: "FieldWidget.6ad000000000000000000052",
    type: "fieldWidget",
    widgetType: "input",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name: "booleanDefault",
    label: "Checkbox",
    configuration: { _hid: "" },
};

/**
 * The switch of a field `Active` with `defaultValue`, rendered with `value`, as its checked state. The default is
 * whatever raw data can carry — not only a boolean — so the field is typed as such data.
 */
function renderBox(value: boolean | null | undefined, defaultValue: unknown): { checked: boolean } {
    const field = {
        _hid: FIELD_HID,
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "active",
        label: "Active",
        fieldType: "boolean",
        optional: true,
        defaultValue,
    } as IField as IFieldBoolean;
    const props = {
        _hid: FIELD_HID,
        id: FIELD_HID,
        field,
        value,
        initialValue: value,
        path: ["active"],
        schemaPath: ["active"],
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
        widget: WIDGET,
        formConfiguration: { mode: FormValidationModes.edit },
    } as Props;
    render(<FieldBooleanDefault {...props} />);
    const control = screen.getByRole("switch", { name: "Active" });
    return { checked: control.getAttribute("aria-checked") === "true" };
}

describe("FieldBooleanDefault", () => {
    it("shows a value that is not there checked for a real true default", () => {
        expect(renderBox(undefined, true).checked).toBe(true);
    });

    it.each<[string, unknown]>([
        ["false", false],
        ["no default", undefined],
        ["a null default", null],
    ])("shows a value that is not there unchecked for %s", (_what, defaultValue) => {
        expect(renderBox(undefined, defaultValue).checked).toBe(false);
    });

    // Where no form state was seeded (the value is undefined), a non-boolean default must not show as checked.
    it.each<[string, unknown]>([
        ["an unresolved expression", "{{context(currentUser:/currentUser/isAdmin)}}"],
        ["the text 'true'", "true"],
        ["a number", 1],
        ["a list of expressions", ["{{context(hostContext:/duplicate)}}"]],
    ])("shows a value that is not there unchecked for a non-boolean default: %s", (_what, defaultValue) => {
        expect(renderBox(undefined, defaultValue).checked).toBe(false);
    });

    it("shows a value cleared on purpose (null) unchecked, whatever the default", () => {
        expect(renderBox(null, true).checked).toBe(false);
    });

    it.each<[boolean, unknown]>([
        [false, true],
        [true, false],
        [true, "{{context(currentUser:/currentUser/isAdmin)}}"],
    ])("shows a stored %s as stored, whatever the default (%s)", (value, defaultValue) => {
        expect(renderBox(value, defaultValue).checked).toBe(value);
    });
});
