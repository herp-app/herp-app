import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Spec of the designers' palette panel: it starts at the designer's default width, the resize
 * handle on its right edge makes it wider or narrower within its bounds, and the width is kept per
 * designer.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const { default: DesignerPalettePanel, PALETTE_MIN_WIDTH } = await import("./DesignerPalettePanel");

afterEach(() => cleanup());

function renderPanel(store = createStore()) {
    render(<Provider store={store}><DesignerPalettePanel id="layout" defaultWidth={260}><p>Region (Stack)</p></DesignerPalettePanel></Provider>);
    return screen.getByRole("separator", { name: "Resize the element list" });
}

describe("<DesignerPalettePanel>", () => {
    it("starts at the designer's default width and holds the palette", () => {
        const handle = renderPanel();
        expect(handle.getAttribute("aria-valuenow")).toBe("260");
        expect(screen.getByText("Region (Stack)")).toBeTruthy();
    });

    it("gets wider and narrower with the handle, never below its minimum, and keeps the width", () => {
        const store = createStore();
        const handle = renderPanel(store);
        fireEvent.keyDown(handle, { key: "ArrowRight" });
        expect(handle.getAttribute("aria-valuenow")).toBe("276");
        for (let step = 0; step < 20; step++) fireEvent.keyDown(handle, { key: "ArrowLeft" });
        expect(handle.getAttribute("aria-valuenow")).toBe(String(PALETTE_MIN_WIDTH));
        cleanup();
        expect(renderPanel(store).getAttribute("aria-valuenow")).toBe(String(PALETTE_MIN_WIDTH));
    });
});
