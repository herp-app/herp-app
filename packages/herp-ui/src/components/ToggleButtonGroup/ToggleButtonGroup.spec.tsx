// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToggleButton, ToggleButtonGroup } from "./ToggleButtonGroup";

/**
 * @file Specs of the herp-ui ToggleButtonGroup: exactly one option is pressed (exclusive, as MUI's
 * `exclusive`), a press on another one reports its value, a press on the pressed one keeps it (no
 * empty choice), a disabled group reports nothing. Rendered with react-dom into jsdom.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
});

function renderGroup(onChange: (value: string) => void, disabled = false): HTMLButtonElement[] {
    React.act(() => {
        root.render(
            <ToggleButtonGroup value="stack" onChange={onChange} aria-label="Layout" disabled={disabled}>
                <ToggleButton value="stack">stack</ToggleButton>
                <ToggleButton value="grid">grid</ToggleButton>
            </ToggleButtonGroup>,
        );
    });
    return Array.from(container.querySelectorAll("button"));
}

describe("ToggleButtonGroup", () => {
    it("presses the current value and names the group", () => {
        const buttons = renderGroup(vi.fn());
        expect(container.querySelector("[role='group']")?.getAttribute("aria-label")).toBe("Layout");
        expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    });

    it("reports another value, and keeps the pressed one when it is pressed again", () => {
        const onChange = vi.fn();
        const buttons = renderGroup(onChange);
        React.act(() => buttons[1].click());
        expect(onChange).toHaveBeenCalledWith("grid");
        React.act(() => buttons[0].click());
        expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("reports nothing while disabled", () => {
        const onChange = vi.fn();
        const buttons = renderGroup(onChange, true);
        React.act(() => buttons[1].click());
        expect(onChange).not.toHaveBeenCalled();
    });
});
