// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IconButton } from "../IconButton/IconButton";
import { Button } from "./Button";

/**
 * @file Specs of the herp-ui Button and IconButton contract: MUI's default `type="button"`, the look
 * as data attributes, and the loading state (disabled but focusable, `aria-busy`, a spinner in place
 * of the start icon, no click), and a disabled button that stays focusable for its tooltip. Rendered with react-dom into jsdom (no Testing Library).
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

function renderButton(element: React.ReactElement): HTMLButtonElement {
    React.act(() => {
        root.render(element);
    });
    const button = container.querySelector("button");
    if (!button) {
        throw new Error("no <button> rendered");
    }
    return button;
}

describe("Button", () => {
    it("is a text button of type button by default", () => {
        const button = renderButton(<Button>Save</Button>);
        expect(button.type).toBe("button");
        expect(button.dataset.variant).toBe("text");
        expect(button.dataset.color).toBe("primary");
        expect(button.dataset.size).toBe("medium");
    });

    it("keeps an explicit submit type", () => {
        expect(renderButton(<Button type="submit">Save</Button>).type).toBe("submit");
    });

    it("while loading: busy, focusable, not clickable, spinner instead of the start icon", () => {
        const onClick = vi.fn();
        const button = renderButton(
            <Button variant="contained" loading startIcon={<span data-testid="icon" />} onClick={onClick}>Save</Button>,
        );
        expect(button.getAttribute("aria-busy")).toBe("true");
        expect(button.dataset.loading).toBe("");
        expect(button.hasAttribute("data-disabled")).toBe(true);
        expect(button.querySelector("[data-testid='icon']")).toBeNull();
        expect(button.querySelector("svg")).not.toBeNull();

        button.focus();
        expect(document.activeElement).toBe(button);

        React.act(() => button.click());
        expect(onClick).not.toHaveBeenCalled();
    });

    it("disabled but focusable: aria-disabled, reachable, not clickable", () => {
        const onClick = vi.fn();
        const button = renderButton(<Button disabled focusableWhenDisabled onClick={onClick}>Edit</Button>);
        expect(button.disabled).toBe(false);
        expect(button.getAttribute("aria-disabled")).toBe("true");
        expect(button.hasAttribute("data-disabled")).toBe(true);

        button.focus();
        expect(document.activeElement).toBe(button);

        React.act(() => button.click());
        expect(onClick).not.toHaveBeenCalled();
    });
});

describe("IconButton", () => {
    it("is a medium, default-coloured button of type button", () => {
        const button = renderButton(<IconButton aria-label="Edit"><span /></IconButton>);
        expect(button.type).toBe("button");
        expect(button.dataset.color).toBe("default");
        expect(button.dataset.size).toBe("medium");
        expect(button.getAttribute("aria-label")).toBe("Edit");
    });
});
