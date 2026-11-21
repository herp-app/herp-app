import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Spec of the header toggle that shows or hides the empty fields of a display: a toggle
 * button with one name ("Show empty fields") whose state is only `aria-pressed`, so a screen
 * reader hears the state once and never a name that says the opposite.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const { default: ShowEmptyFieldsToggle } = await import("./ShowEmptyFieldsToggle");

afterEach(() => cleanup());

describe("<ShowEmptyFieldsToggle>", () => {
    it("keeps its name and tells its state by aria-pressed only", () => {
        render(<Provider store={createStore()}><ShowEmptyFieldsToggle /></Provider>);
        const toggle = screen.getByRole("button", { name: "Show empty fields" });
        expect(toggle.getAttribute("aria-pressed")).toBe("false");

        fireEvent.click(toggle);
        const pressed = screen.getByRole("button", { name: "Show empty fields" });
        expect(pressed.getAttribute("aria-pressed")).toBe("true");
    });
});
