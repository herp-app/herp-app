import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import FieldStringColor from "./FieldStringColor";

/**
 * @file Spec of the colour picker input: it offers the ten herp-ui colours as presets, a preset
 * writes its key, a stored older MUI name marks the herp-ui colour it became, and a hex is only
 * written when it is a colour (`isColorValue`).
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

// The real modal portals into the app's modal root, which this spec does not mount.
vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, children }: { open: boolean; label: string; children: ReactNode }) => (open
        ? <div role="dialog" aria-label={label}>{children}</div>
        : null),
}));

const field = {
    _hid: "Field__string.65f000000000000000000040", type: "field", fieldType: "string",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "color", label: "Color", optional: true,
    options: { format: "color" },
} as unknown as IFieldString;

type Props = IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IValues>>;

function renderPicker(value: string | undefined) {
    const onChange = vi.fn<(value: string | null, path: Array<string | number>) => void>();
    const props = {
        value, field, path: ["color"], onChange, onFocus: () => undefined, onBlur: () => undefined,
        error: undefined, errorShow: false, focusingUsers: [], editedUsers: [],
    } as unknown as Props;
    render(<FieldStringColor {...props} />);
    // The text box opens the picker.
    fireEvent.click(screen.getByRole("textbox", { name: "Color" }));
    return { onChange, dialog: screen.getByRole("dialog", { name: "Select Color" }) };
}

const PRESETS = ["Blue", "Purple", "Indigo", "Teal", "Green", "Orange", "Red", "Pink", "Brown", "Grey"];

afterEach(() => cleanup());

describe("FieldStringColor (input)", () => {
    it("offers the ten herp-ui colours as presets", () => {
        const { dialog } = renderPicker(undefined);
        const presets = within(dialog).getAllByRole("button", { pressed: false }).map((button) => button.getAttribute("aria-label"));
        expect(presets).toEqual(PRESETS);
    });

    it("writes the key of a preset", () => {
        const { dialog, onChange } = renderPicker(undefined);
        fireEvent.click(within(dialog).getByRole("button", { name: "Orange" }));
        expect(onChange).toHaveBeenCalledWith("amber", ["color"]);
    });

    it("marks the herp-ui colour a stored older MUI name became", () => {
        const { dialog } = renderPicker("orange");
        expect(within(dialog).getByRole("button", { name: "Orange" }).getAttribute("aria-pressed")).toBe("true");
    });

    it("writes a hex only when it is a colour", () => {
        const { dialog, onChange } = renderPicker(undefined);
        const hex = within(dialog).getByRole("textbox", { name: "Hex Color" });
        const use = within(dialog).getByRole("button", { name: "Use this hex color" });

        fireEvent.change(hex, { target: { value: "#000;}body{x" } });
        expect(use.hasAttribute("disabled")).toBe(true);

        fireEvent.change(hex, { target: { value: "#1a2b3c" } });
        fireEvent.click(use);
        expect(onChange).toHaveBeenCalledWith("#1a2b3c", ["color"]);
    });
});
