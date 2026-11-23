// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MenuItem } from "../Menu/Menu";
import { ContextMenu } from "./ContextMenu";

/**
 * @file Specs of the herp-ui ContextMenu: a right-click on its child opens the menu, choosing an item
 * calls it and closes the menu; a disabled ContextMenu does not open; Shift+F10 on the focused child
 * opens it too (from the keyboard, below the element); `keepBrowserMenu` leaves a right-click to the
 * browser. Rendered with react-dom into jsdom.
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

function renderMenu(onOpen: () => void, disabled = false): HTMLButtonElement {
    React.act(() => {
        root.render(
            <ContextMenu
                disabled={disabled}
                menuLabel="Persona"
                menu={<MenuItem onClick={onOpen}>Open in new tab</MenuItem>}
            >
                <button type="button">Sales</button>
            </ContextMenu>,
        );
    });
    const trigger = container.querySelector("button");
    if (!trigger) throw new Error("no trigger");
    return trigger;
}

const items = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']"));

function rightClick(element: HTMLElement): void {
    React.act(() => {
        element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 20 }));
    });
}

describe("ContextMenu", () => {
    it("opens on a right-click, runs the chosen item and closes", () => {
        const onOpen = vi.fn();
        const trigger = renderMenu(onOpen);
        expect(items()).toHaveLength(0);
        rightClick(trigger);
        expect(items().map((item) => item.textContent)).toEqual(["Open in new tab"]);
        React.act(() => items()[0].click());
        expect(onOpen).toHaveBeenCalledTimes(1);
        expect(items()).toHaveLength(0);
    });

    it("stays closed while disabled", () => {
        const trigger = renderMenu(vi.fn(), true);
        rightClick(trigger);
        expect(items()).toHaveLength(0);
    });

    it("opens from the keyboard with Shift+F10", () => {
        const trigger = renderMenu(vi.fn());
        trigger.focus();
        React.act(() => {
            trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
        });
        expect(items()).toHaveLength(1);
    });

    it("leaves a right-click to the browser when keepBrowserMenu says so", () => {
        const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 20 });
        React.act(() => {
            root.render(
                <ContextMenu menuLabel="Row" keepBrowserMenu={() => true} menu={<MenuItem>Edit</MenuItem>}>
                    <button type="button">Row</button>
                </ContextMenu>,
            );
        });
        const trigger = container.querySelector("button");
        React.act(() => { trigger?.dispatchEvent(event); });
        expect(items()).toHaveLength(0);
        expect(event.defaultPrevented).toBe(false);
    });
});
