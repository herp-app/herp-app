// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tab, TabContext, TabList, TabPanel, Tabs } from "./Tabs";

/**
 * @file Specs of the herp-ui Tabs contract taken over from MUI: the bar is a named `tablist`, the
 * active tab is selected, a click calls `onChange` with the tab's value, a disabled tab does not,
 * and with TabContext only the active panel shows, linked to its tab. Rendered with react-dom into
 * jsdom (no Testing Library).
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

async function render(element: React.ReactElement): Promise<void> {
    await React.act(async () => {
        root.render(element);
    });
}

function tabs(): HTMLButtonElement[] {
    return Array.from(container.querySelectorAll<HTMLButtonElement>("[role=tab]"));
}

describe("Tabs", () => {
    it("is a named tablist with the active tab selected", async () => {
        await render(
            <Tabs value="b" aria-label="Designer">
                <Tab value="a" label="Fields" />
                <Tab value="b" label="Layout" />
            </Tabs>,
        );
        expect(container.querySelector("[role=tablist]")?.getAttribute("aria-label")).toBe("Designer");
        expect(tabs().map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    });

    it("calls onChange with the clicked tab's value, not for a disabled tab", async () => {
        const onChange = vi.fn();
        await render(
            <Tabs value="a" onChange={onChange}>
                <Tab value="a" label="A" />
                <Tab value="b" label="B" />
                <Tab value="c" label="C" disabled />
            </Tabs>,
        );
        await React.act(async () => {
            tabs()[1]?.click();
        });
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange.mock.calls[0]?.[1]).toBe("b");
        await React.act(async () => {
            tabs()[2]?.click();
        });
        expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("shows only the active panel, linked to its tab", async () => {
        await render(
            <TabContext value={1}>
                <TabList>
                    <Tab value={0} label="Details" />
                    <Tab value={1} label="Orders" />
                </TabList>
                <TabPanel value={0}>details</TabPanel>
                <TabPanel value={1}>orders</TabPanel>
            </TabContext>,
        );
        const visible = Array.from(container.querySelectorAll("[role=tabpanel]")).filter((panel) => !panel.hasAttribute("hidden"));
        expect(visible.map((panel) => panel.textContent)).toEqual(["orders"]);
        expect(visible[0]?.getAttribute("aria-labelledby")).toBe(tabs()[1]?.id);
    });
});
