// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { List, ListItem, ListItemButton, ListItemText } from "./List";

/**
 * @file Specs of the herp-ui List family: a ListItemButton is a `<button type="button">` by default,
 * a `<div>` with button behaviour (click, Enter, Space, disabled) for rows that hold links or buttons,
 * the `result` variant and the `divider` of a ListItem as data attributes. Rendered with react-dom
 * into jsdom (no Testing Library).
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
    vi.restoreAllMocks();
});

function render(element: React.ReactElement): void {
    React.act(() => {
        root.render(element);
    });
}

function row(): HTMLElement {
    const element = container.querySelector<HTMLElement>("li > *");
    if (!element) {
        throw new Error("no row rendered");
    }
    return element;
}

function key(element: HTMLElement, name: string): void {
    React.act(() => {
        element.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
        element.dispatchEvent(new KeyboardEvent("keyup", { key: name, bubbles: true, cancelable: true }));
    });
}

describe("ListItemButton", () => {
    it("is a button of type button by default", () => {
        render(<List><ListItem><ListItemButton>Orders</ListItemButton></ListItem></List>);
        const button = row();
        expect(button.tagName).toBe("BUTTON");
        expect((button as HTMLButtonElement).type).toBe("button");
        expect(button.hasAttribute("data-variant")).toBe(false);
    });

    it("as a div: a focusable button role that runs on click, Enter and Space", () => {
        const onClick = vi.fn();
        render(<List><ListItem><ListItemButton element="div" onClick={onClick}>Order 1001</ListItemButton></ListItem></List>);
        const div = row();
        expect(div.tagName).toBe("DIV");
        expect(div.getAttribute("role")).toBe("button");
        expect(div.tabIndex).toBe(0);
        expect(div.hasAttribute("type")).toBe(false);

        React.act(() => div.click());
        expect(onClick).toHaveBeenCalledTimes(1);

        div.focus();
        expect(document.activeElement).toBe(div);
        key(div, "Enter");
        expect(onClick).toHaveBeenCalledTimes(2);
        key(div, " ");
        expect(onClick).toHaveBeenCalledTimes(3);
    });

    it("as a div: may hold a link and a button without a nesting warning", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        render(
            <List>
                <ListItem>
                    <ListItemButton element="div">
                        <a href="#order">Order 1001</a>
                        <button type="button">Copy</button>
                    </ListItemButton>
                </ListItem>
            </List>,
        );
        expect(row().querySelector("a")).not.toBeNull();
        expect(error).not.toHaveBeenCalled();
    });

    it("as a div, disabled: marked and not clickable", () => {
        const onClick = vi.fn();
        render(<List><ListItem><ListItemButton element="div" disabled onClick={onClick}>Archive</ListItemButton></ListItem></List>);
        const div = row();
        expect(div.getAttribute("aria-disabled")).toBe("true");
        expect(div.hasAttribute("data-disabled")).toBe(true);
        React.act(() => div.click());
        expect(onClick).not.toHaveBeenCalled();
    });

    it("carries the result variant and its selected state as data attributes", () => {
        render(<List><ListItem><ListItemButton variant="result" selected>Order 1001</ListItemButton></ListItem></List>);
        const button = row();
        expect(button.dataset.variant).toBe("result");
        expect(button.dataset.selected).toBe("");
    });
});

describe("ListItem", () => {
    it("marks a divider below the row", () => {
        render(
            <List>
                <ListItem divider><ListItemText primary="Order 1001" /></ListItem>
                <ListItem><ListItemText primary="Order 1002" /></ListItem>
            </List>,
        );
        const [first, second] = Array.from(container.querySelectorAll("li"));
        expect(first.dataset.divider).toBe("");
        expect(second.hasAttribute("data-divider")).toBe(false);
    });
});
