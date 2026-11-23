// @vitest-environment jsdom
import type { ISavedViewFilter } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * @file Specs of the view filter bar's menu on herp-ui: the predefined and own filters sit in named
 * groups with the applied one selected; choosing one applies it; an own filter is deleted through its
 * row's action and a confirmation dialog; "Save current filter" asks for a label and saves it.
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const { default: SavedFiltersMenu } = await import("./SavedFiltersMenu");

const PREDEFINED = [{ label: "Open orders" }] as unknown as ISavedViewFilter[];
const OWN = [{ label: "Samples" }] as unknown as ISavedViewFilter[];

function renderMenu(overrides: Partial<Parameters<typeof SavedFiltersMenu>[0]> = {}) {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const props = {
        anchorEl: anchor, open: true, onClose: vi.fn(), predefined: PREDEFINED, userFilters: OWN,
        activeLabel: "Open orders", onApply: vi.fn(), onDelete: vi.fn(), canSave: true, onSave: vi.fn(),
        onEditConditions: vi.fn(), conditionsOpen: false, ...overrides,
    };
    render(<SavedFiltersMenu {...props} />);
    return props;
}

afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
});

describe("<SavedFiltersMenu>", () => {
    it("shows the filters in named groups, the applied one selected", () => {
        renderMenu();
        expect(screen.getByRole("group", { name: "Predefined filters" })).toBeTruthy();
        expect(screen.getByRole("group", { name: "My filters" })).toBeTruthy();
        expect(screen.getByRole("menuitem", { name: "Open orders" }).hasAttribute("data-selected")).toBe(true);
        expect(screen.getByRole("menuitem", { name: "Samples" }).hasAttribute("data-selected")).toBe(false);
    });

    it("applies a filter and closes", () => {
        const props = renderMenu();
        act(() => screen.getByRole("menuitem", { name: "Samples" }).click());
        expect(props.onApply).toHaveBeenCalledWith(OWN[0]);
        expect(props.onClose).toHaveBeenCalled();
    });

    it("deletes an own filter after the confirmation", () => {
        const props = renderMenu();
        act(() => screen.getByRole("menuitem", { name: "Delete filter «Samples»" }).click());
        expect(props.onApply).not.toHaveBeenCalled();
        const dialog = screen.getByRole("alertdialog");
        act(() => {
            Array.from(dialog.querySelectorAll("button")).find((button) => button.textContent === "Delete")?.click();
        });
        expect(props.onDelete).toHaveBeenCalledWith("Samples");
    });

    it("saves the current filter under the typed label", () => {
        const props = renderMenu();
        act(() => screen.getByRole("menuitem", { name: "Save current filter" }).click());
        const input = screen.getByRole("textbox", { name: "Label" });
        fireEvent.change(input, { target: { value: "Late orders" } });
        act(() => screen.getByRole("button", { name: "Save" }).click());
        expect(props.onSave).toHaveBeenCalledWith("Late orders");
    });
});
