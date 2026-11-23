// @vitest-environment jsdom
import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * @file Spec of the password input on herp-ui: the label above the box (no MUI outline), a button
 * that shows or hides the typed text, and in an edit form a stored password stays hidden behind a
 * "Change" button in the box (a read-only box, not a greyed one) until the person wants to replace it.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const formConfiguration = { mode: "create" };
vi.mock("../../../forms/formContext/FormContext", async (importOriginal) => ({
    ...await importOriginal<typeof import("../../../forms/formContext/FormContext")>(),
    useFormConfiguration: () => formConfiguration,
}));

const { default: FieldPasswordDefault } = await import("./FieldPasswordDefault");

const field = {
    _hid: "Field__string.6b0058200000000000000001", type: "field", fieldType: "string",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "password", label: "Password", optional: true,
} as unknown as IFieldString;

type Props = IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IValues>>;

function renderInput(value: string | undefined) {
    const onChange = vi.fn<(value: string | null, path: Array<string | number>) => void>();
    const props = {
        value, field, path: ["password"], onChange, onFocus: () => undefined, onBlur: () => undefined,
        error: undefined, errorShow: false, focusingUsers: [], editedUsers: [],
    } as unknown as Props;
    const { container } = render(<FieldPasswordDefault {...props} />);
    return { onChange, container };
}

afterEach(() => {
    cleanup();
    formConfiguration.mode = "create";
});

describe("FieldPasswordDefault (input)", () => {
    it("is a password box named by its label, without an outline legend", () => {
        const { container } = renderInput("secret");
        const input = container.querySelector("input");
        expect(input?.getAttribute("type")).toBe("password");
        expect(screen.getByLabelText(/Password/).tagName).toBe("INPUT");
        expect(container.querySelector("legend, fieldset")).toBeNull();
    });

    it("shows and hides the typed text", () => {
        const { container } = renderInput("secret");
        fireEvent.click(screen.getByRole("button", { name: "Show password" }));
        expect(container.querySelector("input")?.getAttribute("type")).toBe("text");
        fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
        expect(container.querySelector("input")?.getAttribute("type")).toBe("password");
    });

    it("keeps a stored password behind a Change button while editing", () => {
        formConfiguration.mode = "edit";
        const { container } = renderInput(undefined);
        expect(container.querySelector("input")?.readOnly).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "Change" }));
        expect(container.querySelector("input")?.readOnly).toBe(false);
        expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    });
});
