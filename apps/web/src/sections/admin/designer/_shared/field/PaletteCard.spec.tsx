// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PaletteCard } from "./PaletteCard";

/**
 * @file Spec of the designer palette card: it shows icon, label and description and takes the drag
 * listeners; a disabled card is marked and takes none. Its compact look in a narrow palette is CSS
 * (PaletteCard.module.css, a container query).
 */

afterEach(() => cleanup());

describe("<PaletteCard>", () => {
    it("shows its parts and takes the drag listeners", () => {
        const onPointerDown = vi.fn();
        render(<PaletteCard dragRef={() => undefined} listeners={{ onPointerDown }} icon={<span>icon</span>} label="Region (Stack)" description="A vertical stack region" />);
        expect(screen.getByText("icon")).toBeTruthy();
        expect(screen.getByText("A vertical stack region")).toBeTruthy();
        fireEvent.pointerDown(screen.getByText("Region (Stack)"));
        expect(onPointerDown).toHaveBeenCalledTimes(1);
    });

    it("is marked and takes no listeners while disabled", () => {
        const onPointerDown = vi.fn();
        const { container } = render(<PaletteCard dragRef={() => undefined} listeners={{ onPointerDown }} label="Title" disabled />);
        expect(container.firstElementChild?.hasAttribute("data-disabled")).toBe(true);
        fireEvent.pointerDown(screen.getByText("Title"));
        expect(onPointerDown).not.toHaveBeenCalled();
    });
});
