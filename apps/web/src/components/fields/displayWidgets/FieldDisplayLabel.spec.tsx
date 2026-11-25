// @vitest-environment jsdom
import type { IField } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

/**
 * @file Spec of the label of an empty display field in a `*Hide` mode: hidden as configured, but
 * shown while the viewer asked to see the empty fields of a display that hides them, so an empty
 * field still says what it is.
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const { FieldDisplayLabel, RevealEmptyLabelsContext } = await import("./FieldDisplayLabel");

const FIELD = { _hid: "Field__reference.627e5df59ca17db9c76c2053", type: "field", fieldType: "reference", name: "manager", label: "Customer Manager" } as unknown as IField;

afterEach(() => cleanup());

describe("FieldDisplayLabel in aboveHide mode", () => {
    it("hides the label of an empty value", () => {
        render(<FieldDisplayLabel field={FIELD} hasValue={false} mode="aboveHide">{null}</FieldDisplayLabel>);
        expect(screen.queryByText("Customer Manager")).toBeNull();
    });

    it("shows the label of an empty value while the viewer shows the empty fields", () => {
        render(<RevealEmptyLabelsContext.Provider value><FieldDisplayLabel field={FIELD} hasValue={false} mode="aboveHide">{null}</FieldDisplayLabel></RevealEmptyLabelsContext.Provider>);
        expect(screen.getByText("Customer Manager")).toBeTruthy();
    });

    it("keeps a disabled label off also then", () => {
        render(<RevealEmptyLabelsContext.Provider value><FieldDisplayLabel field={FIELD} hasValue={false} mode="disable">{null}</FieldDisplayLabel></RevealEmptyLabelsContext.Provider>);
        expect(screen.queryByText("Customer Manager")).toBeNull();
    });
});
