// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Menu, MenuItem, MenuSwitchItem } from "./Menu";

/**
 * @file Specs of the herp-ui Menu's MUI shape: closed renders nothing, open renders the items at the
 * anchor, choosing an item calls its `onClick` and then `onClose`, a disabled item does neither; a
 * MenuSwitchItem is a menuitemcheckbox that reports the new state and keeps the menu open.
 * Rendered with react-dom into jsdom (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let anchor: HTMLButtonElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    anchor = document.createElement("button");
    document.body.append(anchor, container);
    root = createRoot(container);
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
    anchor.remove();
});

function renderMenu(open: boolean, onEdit: () => void, onClose: () => void): void {
    React.act(() => {
        root.render(
            <Menu open={open} anchorEl={anchor} onClose={onClose} aria-label="Actions">
                <MenuItem onClick={onEdit}>Edit</MenuItem>
                <MenuItem disabled onClick={onEdit}>Delete</MenuItem>
            </Menu>,
        );
    });
}

function findItem(text: string): HTMLElement {
    const item = Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']")).find((element) => element.textContent === text);
    if (!item) {
        throw new Error(`no menu item "${text}"`);
    }
    return item;
}

describe("Menu", () => {
    it("renders nothing while closed", () => {
        renderMenu(false, vi.fn(), vi.fn());
        expect(document.querySelectorAll("[role='menuitem']")).toHaveLength(0);
    });

    it("calls the item's onClick and then onClose when an item is chosen", () => {
        const onEdit = vi.fn();
        const onClose = vi.fn();
        renderMenu(true, onEdit, onClose);
        React.act(() => findItem("Edit").click());
        expect(onEdit).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("ignores a disabled item", () => {
        const onEdit = vi.fn();
        const onClose = vi.fn();
        renderMenu(true, onEdit, onClose);
        const item = findItem("Delete");
        expect(item.hasAttribute("data-disabled")).toBe(true);
        React.act(() => item.click());
        expect(onEdit).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("toggles a switch item and keeps the menu open", () => {
        const onChange = vi.fn();
        const onClose = vi.fn();
        React.act(() => {
            root.render(
                <Menu open anchorEl={anchor} onClose={onClose} aria-label="Account">
                    <MenuSwitchItem checked={false} onCheckedChange={onChange}>Dark mode</MenuSwitchItem>
                </Menu>,
            );
        });
        const item = document.querySelector<HTMLElement>("[role='menuitemcheckbox']");
        if (!item) {
            throw new Error("no switch item");
        }
        expect(item.getAttribute("aria-checked")).toBe("false");
        React.act(() => item.click());
        expect(onChange).toHaveBeenCalledWith(true);
        expect(onClose).not.toHaveBeenCalled();
    });
});
