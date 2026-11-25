// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ResizeHandle from "./ResizeHandle";

/**
 * @file Spec of the one resize handle of the app (left menu, sidebar rail, designer sidebar): it sits
 * on the edge of the panel it resizes, a drag away from the panel makes the panel wider, the arrow
 * keys do the same in steps, and every handle takes its look from the same stylesheet.
 */

beforeAll(() => {
    // jsdom has no pointer capture.
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
});

afterEach(() => cleanup());

/** A pointer event with a position: jsdom's fireEvent.pointer* drops clientX. */
function pointer(element: Element, type: "pointerdown" | "pointermove" | "pointerup", clientX: number): void {
    fireEvent(element, new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));
}

function renderHandle(edge: "left" | "right", width = 300) {
    const onChange = vi.fn<(width: number) => void>();
    render(<ResizeHandle edge={edge} width={width} label="Resize" onChange={onChange} />);
    return { onChange, handle: screen.getByRole("separator", { name: "Resize" }) };
}

describe("ResizeHandle", () => {
    it("is a vertical separator that carries the width and its edge", () => {
        const { handle } = renderHandle("right", 320);
        expect(handle.getAttribute("aria-orientation")).toBe("vertical");
        expect(handle.getAttribute("aria-valuenow")).toBe("320");
        expect(handle.getAttribute("data-edge")).toBe("right");
        expect(handle.tabIndex).toBe(0);
    });

    it("on a right edge: a drag to the right makes the panel wider, to the left narrower", () => {
        const { handle, onChange } = renderHandle("right");
        pointer(handle, "pointerdown", 500);
        pointer(handle, "pointermove", 540);
        expect(onChange).toHaveBeenLastCalledWith(340);
        pointer(handle, "pointermove", 470);
        expect(onChange).toHaveBeenLastCalledWith(270);
    });

    it("on a left edge: a drag to the left makes the panel wider, to the right narrower", () => {
        const { handle, onChange } = renderHandle("left");
        pointer(handle, "pointerdown", 500);
        pointer(handle, "pointermove", 460);
        expect(onChange).toHaveBeenLastCalledWith(340);
        pointer(handle, "pointermove", 530);
        expect(onChange).toHaveBeenLastCalledWith(270);
    });

    it("does nothing on a move without a press, and stops once the pointer is up", () => {
        const { handle, onChange } = renderHandle("right");
        pointer(handle, "pointermove", 540);
        expect(onChange).not.toHaveBeenCalled();
        pointer(handle, "pointerdown", 500);
        pointer(handle, "pointerup", 500);
        pointer(handle, "pointermove", 540);
        expect(onChange).not.toHaveBeenCalled();
    });

    it("moves with the arrow keys: the key that points away from the panel widens it", () => {
        const right = renderHandle("right");
        fireEvent.keyDown(right.handle, { key: "ArrowRight" });
        expect(right.onChange).toHaveBeenLastCalledWith(316);
        fireEvent.keyDown(right.handle, { key: "ArrowLeft" });
        expect(right.onChange).toHaveBeenLastCalledWith(284);
        cleanup();

        const left = renderHandle("left");
        fireEvent.keyDown(left.handle, { key: "ArrowLeft" });
        expect(left.onChange).toHaveBeenLastCalledWith(316);
        fireEvent.keyDown(left.handle, { key: "ArrowRight" });
        expect(left.onChange).toHaveBeenLastCalledWith(284);
    });
});

describe("ResizeHandle styles", () => {
    // Vitest runs in the app folder.
    const css = readFileSync(join(process.cwd(), "src/ui/resizeHandle/ResizeHandle.module.css"), "utf-8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
    const declarations = (selector: string): string => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const rule = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
        if (!rule) throw new Error(`ResizeHandle.module.css has no rule for ${selector}`);
        return rule[1];
    };

    it("lies over its edge, half on each side, on the left and on the right alike", () => {
        expect(declarations('.handle[data-edge="left"]')).toMatch(/left:\s*calc\(-1 \* var\(--herp-space-0-5\)\)/);
        expect(declarations('.handle[data-edge="right"]')).toMatch(/right:\s*calc\(-1 \* var\(--herp-space-0-5\)\)/);
        expect(declarations(".handle")).toMatch(/width:\s*var\(--herp-space-1\)/);
    });

    it("shows in the primary colour on hover and on keyboard focus", () => {
        const rule = /\.handle:hover,\s*\.handle:focus-visible\s*\{([^}]*)\}/.exec(css);
        expect(rule, "one rule for hover and focus").not.toBeNull();
        expect((rule as RegExpExecArray)[1]).toMatch(/background-color:\s*var\(--herp-color-primary\)/);
    });
});
