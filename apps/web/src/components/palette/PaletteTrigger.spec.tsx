// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Specs of the search trigger in the app bar: a click opens the palette, and a pulsing dot
 * shows that a panel in the palette has something new, only while the palette is closed.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const { default: PaletteTrigger } = await import("./PaletteTrigger");
const { paletteOpenAtom } = await import("../../app/AppContext");
const { paletteNewsAtom } = await import("./paletteState");

function renderTrigger() {
    const store = createStore();
    render(<Provider store={store}><PaletteTrigger /></Provider>);
    return store;
}

const dot = () => document.querySelector("[data-variant=dot]");

afterEach(() => {
    cleanup();
});

describe("PaletteTrigger", () => {
    it("opens the palette on a click", () => {
        const store = renderTrigger();

        act(() => { fireEvent.click(screen.getByRole("button")); });

        expect(store.get(paletteOpenAtom)).toBe(true);
    });

    it("shows a pulsing dot while a panel has something new and the palette is closed", () => {
        const store = renderTrigger();
        expect(dot()).toBeNull();

        act(() => { store.set(paletteNewsAtom, true); });
        expect(dot()).not.toBeNull();
        expect(dot()?.hasAttribute("data-pulse")).toBe(true);

        act(() => { store.set(paletteOpenAtom, true); });
        expect(dot()).toBeNull();
    });
});
