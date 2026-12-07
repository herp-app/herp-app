import type { IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { tabsSettingsFromForm } from "./TabsElementSettings";

/**
 * @file Spec of what placed tabs store from their settings form: every tab keeps its id (the id names
 * the tab's inner slot, so its content stays with it when another tab is removed), a new tab gets a
 * free id and a label, the frame settings are stored only when set, and the open-at-start tab stays.
 */

const form = (values: Record<string, unknown>) => ({ _hid: "", ...values }) as unknown as IValues;

describe("tabsSettingsFromForm", () => {
    it("keeps the id of every tab, also after a tab before it was removed", () => {
        const previous = { tabs: [{ id: "sales", label: "Sales" }, { id: "purchase", label: "Purchase" }] };
        const next = tabsSettingsFromForm(form({ tabs: [{ id: "purchase", label: "Purchase", icon: "" }] }), previous);
        expect(next.tabs).toEqual([{ id: "purchase", label: "Purchase" }]);
    });

    it("gives a new tab a free id and a label", () => {
        const previous = { tabs: [{ id: "tab-1", label: "Sales" }, { id: "tab-3", label: "Purchase" }] };
        const next = tabsSettingsFromForm(form({ tabs: [{ id: "tab-1", label: "Sales" }, { id: "tab-3", label: "Purchase" }, {}] }), previous);
        expect(next.tabs[2]).toEqual({ id: "tab-2", label: "Tab 3" });
    });

    it("keeps an emptied label of an existing tab empty and stores its icon", () => {
        const next = tabsSettingsFromForm(form({ tabs: [{ id: "a", label: "", icon: "sell" }] }), { tabs: [{ id: "a", label: "A" }] });
        expect(next.tabs).toEqual([{ id: "a", label: "", icon: "sell" }]);
    });

    it("stores the frame only as far as it is set", () => {
        const next = tabsSettingsFromForm(form({ tabs: [], label: " Price ", icon: "sell", description: "", variant: "card", collapsible: false, defaultOpen: true }), { tabs: [] });
        expect(next).toEqual({ tabs: [], label: "Price", icon: "sell", variant: "card", collapsible: false, defaultOpen: true });
        expect(tabsSettingsFromForm(form({ tabs: [], label: "" }), { tabs: [] })).toEqual({ tabs: [] });
    });

    it("keeps the tab to open at start", () => {
        const next = tabsSettingsFromForm(form({ tabs: [{ id: "a", label: "A" }] }), { tabs: [{ id: "a", label: "A" }], defaultTab: "a" });
        expect(next.defaultTab).toBe("a");
    });
});
