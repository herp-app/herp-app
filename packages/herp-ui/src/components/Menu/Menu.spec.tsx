// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Menu, MenuGroup, MenuItem, MenuSegmentedItem, MenuSwitchItem } from "./Menu";

/**
 * @file Specs of the herp-ui Menu's MUI shape: closed renders nothing, open renders the items at the
 * anchor, choosing an item calls its `onClick` and then `onClose`, a disabled item does neither; a
 * MenuSwitchItem is a menuitemcheckbox that reports the new state and keeps the menu open; a
 * MenuSegmentedItem is a labelled group of menuitemradio segments that reports the chosen value and
 * keeps the menu open.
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

    it("chooses a segment of a segmented item and keeps the menu open", () => {
        const onChange = vi.fn();
        const onClose = vi.fn();
        React.act(() => {
            root.render(
                <Menu open anchorEl={anchor} onClose={onClose} aria-label="Account">
                    <MenuSegmentedItem
                        label="Appearance"
                        value="system"
                        onValueChange={onChange}
                        options={[
                            { value: "light", icon: "light_mode", label: "Light" },
                            { value: "dark", icon: "dark_mode", label: "Dark" },
                            { value: "system", icon: "desktop_windows", label: "System" },
                        ]}
                    />
                </Menu>,
            );
        });
        const group = document.querySelector<HTMLElement>("[role='group']");
        const labelId = group?.getAttribute("aria-labelledby");
        expect(labelId ? document.getElementById(labelId)?.textContent : null).toBe("Appearance");
        const segments = Array.from(document.querySelectorAll<HTMLElement>("[role='menuitemradio']"));
        expect(segments.map((segment) => segment.getAttribute("aria-label"))).toEqual(["Light", "Dark", "System"]);
        expect(segments.map((segment) => segment.getAttribute("aria-checked"))).toEqual(["false", "false", "true"]);
        React.act(() => segments[1].click());
        expect(onChange).toHaveBeenCalledWith("dark");
        expect(onClose).not.toHaveBeenCalled();
    });

    it("names a group by its label and keeps its items choosable", () => {
        const onApply = vi.fn();
        React.act(() => {
            root.render(
                <Menu open anchorEl={anchor} onClose={vi.fn()} aria-label="Filter">
                    <MenuGroup label="My filters" icon="filter_list">
                        <MenuItem onClick={onApply}>Open orders</MenuItem>
                    </MenuGroup>
                </Menu>,
            );
        });
        const group = document.querySelector<HTMLElement>("[role='group']");
        const labelId = group?.getAttribute("aria-labelledby");
        const heading = labelId ? document.getElementById(labelId)?.cloneNode(true) : null;
        // The accessible name leaves out the decorative icon (aria-hidden).
        if (heading instanceof HTMLElement) heading.querySelectorAll("[aria-hidden='true']").forEach((node) => node.remove());
        expect(heading?.textContent).toBe("My filters");
        React.act(() => findItem("Open orders").click());
        expect(onApply).toHaveBeenCalledTimes(1);
    });

    it("renders a trailing action as its own item in the row, chosen without the main item", () => {
        const onApply = vi.fn();
        const onDelete = vi.fn();
        React.act(() => {
            root.render(
                <Menu open anchorEl={anchor} onClose={vi.fn()} aria-label="Filter">
                    <MenuItem onClick={onApply} trailingAction={{ icon: "delete_outline", label: "Delete filter «Open»", onClick: onDelete }}>Open</MenuItem>
                </Menu>,
            );
        });
        const items = Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']"));
        expect(items).toHaveLength(2);
        expect(items[1].getAttribute("aria-label")).toBe("Delete filter «Open»");
        expect(items[0].parentElement).toBe(items[1].parentElement);
        React.act(() => items[1].click());
        expect(onDelete).toHaveBeenCalledTimes(1);
        expect(onApply).not.toHaveBeenCalled();
    });

    it("renders several trailing actions in their order, each its own item in the row", () => {
        const onOpen = vi.fn();
        const onNewTab = vi.fn();
        const onSplit = vi.fn();
        React.act(() => {
            root.render(
                <Menu open anchorEl={anchor} onClose={vi.fn()} aria-label="Actions">
                    <MenuItem
                        onClick={onOpen}
                        trailingAction={[
                            { icon: "open_in_new", label: "Open in new tab", onClick: onNewTab },
                            { icon: "vertical_split", label: "Open in split", onClick: onSplit },
                        ]}
                    >
                        Show
                    </MenuItem>
                </Menu>,
            );
        });
        const items = Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']"));
        expect(items.map((item) => item.getAttribute("aria-label") ?? item.textContent)).toEqual(["Show", "Open in new tab", "Open in split"]);
        expect(new Set(items.map((item) => item.parentElement)).size).toBe(1);
        React.act(() => items[2].click());
        expect(onSplit).toHaveBeenCalledTimes(1);
        expect(onNewTab).not.toHaveBeenCalled();
        expect(onOpen).not.toHaveBeenCalled();
    });

    it("renders a plain item for an empty list of trailing actions", () => {
        React.act(() => {
            root.render(
                <Menu open anchorEl={anchor} onClose={vi.fn()} aria-label="Actions">
                    <MenuItem trailingAction={[]}>Show</MenuItem>
                </Menu>,
            );
        });
        const items = Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']"));
        expect(items).toHaveLength(1);
        expect(items[0].parentElement?.getAttribute("role")).toBe("menu");
    });
});
