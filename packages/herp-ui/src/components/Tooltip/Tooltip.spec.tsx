// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IconButton } from "../IconButton/IconButton";
import { Tooltip } from "./Tooltip";

/**
 * @file Specs of the herp-ui Tooltip contract taken over from MUI: an empty title renders the child
 * alone, a text title names an unnamed trigger through `aria-label`, and a trigger's own name wins.
 * Rendered with react-dom into jsdom (no Testing Library).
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

function renderTrigger(element: React.ReactElement): HTMLButtonElement {
    React.act(() => {
        root.render(element);
    });
    const button = container.querySelector("button");
    if (!button) {
        throw new Error("no <button> rendered");
    }
    return button;
}

describe("Tooltip", () => {
    it("renders the child alone for an empty title", () => {
        const button = renderTrigger(<Tooltip title=""><IconButton><span /></IconButton></Tooltip>);
        expect(button.getAttribute("aria-label")).toBeNull();
        expect(container.childElementCount).toBe(1);
    });

    it("names an unnamed trigger with a text title", () => {
        const button = renderTrigger(<Tooltip title="Write e-mail"><IconButton><span /></IconButton></Tooltip>);
        expect(button.getAttribute("aria-label")).toBe("Write e-mail");
    });

    it("keeps the trigger's own accessible name", () => {
        const button = renderTrigger(<Tooltip title="Write e-mail"><IconButton aria-label="E-mail"><span /></IconButton></Tooltip>);
        expect(button.getAttribute("aria-label")).toBe("E-mail");
    });
});
