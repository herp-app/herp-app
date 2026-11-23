// @vitest-environment jsdom
import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import FieldStringMultiline from "./FieldStringMultiline";

/**
 * @file Spec of the multiline string input on herp-ui: a textarea named by the label above it (no
 * MUI outline with a legend), as many rows as configured, and an emptied text is stored as null. It
 * grows with its text up to `maxRows` (the kit sizes it by content) unless `autoResize` is off.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const field = {
    _hid: "Field__string.6b0058100000000000000001", type: "field", fieldType: "string",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "notes", label: "Notes", optional: true,
} as unknown as IFieldString;

type Props = IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IValues>>;

function renderInput(value: string | undefined, configuration?: IValues) {
    const onChange = vi.fn<(value: string | null, path: Array<string | number>) => void>();
    const props = {
        value, field, path: ["notes"], onChange, onFocus: () => undefined, onBlur: () => undefined,
        error: undefined, errorShow: false, focusingUsers: [], editedUsers: [],
        widget: configuration ? { _hid: "FieldWidget.x", configuration } : undefined,
    } as unknown as Props;
    const { container } = render(<FieldStringMultiline {...props} />);
    return { onChange, container };
}

afterEach(() => cleanup());

describe("FieldStringMultiline (input)", () => {
    it("is a textarea named by its label, without an outline legend", () => {
        const { container } = renderInput("Call back on Monday");
        const box = screen.getByRole("textbox", { name: "Notes" });
        expect(box.tagName).toBe("TEXTAREA");
        expect(container.querySelector("legend, fieldset")).toBeNull();
    });

    it("shows the configured number of rows", () => {
        renderInput("", { _hid: "", minRows: 5 });
        expect(screen.getByRole("textbox", { name: "Notes" }).getAttribute("rows")).toBe("5");
    });

    it("grows with its text by default, from the configured rows on", () => {
        renderInput("", { _hid: "", minRows: 2 });
        const box = screen.getByRole("textbox", { name: "Notes" });
        expect(box.hasAttribute("data-auto-resize")).toBe(true);
        expect(box.style.getPropertyValue("--text-field-rows")).toBe("2");
        expect(box.hasAttribute("data-max-rows")).toBe(false);
    });

    it("grows without a widget configuration too", () => {
        renderInput("");
        expect(screen.getByRole("textbox", { name: "Notes" }).hasAttribute("data-auto-resize")).toBe(true);
    });

    it("stops growing at the configured maxRows", () => {
        renderInput("", { _hid: "", maxRows: 6 });
        const box = screen.getByRole("textbox", { name: "Notes" });
        expect(box.hasAttribute("data-max-rows")).toBe(true);
        expect(box.style.getPropertyValue("--text-field-max-rows")).toBe("6");
    });

    it("keeps its height when autoResize is switched off", () => {
        renderInput("", { _hid: "", autoResize: false, minRows: 4, maxRows: 6 });
        const box = screen.getByRole("textbox", { name: "Notes" });
        expect(box.hasAttribute("data-auto-resize")).toBe(false);
        expect(box.getAttribute("rows")).toBe("4");
    });

    it("stores an emptied text as null", () => {
        const { onChange } = renderInput("x");
        fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "" } });
        expect(onChange).toHaveBeenCalledWith(null, ["notes"]);
    });
});
