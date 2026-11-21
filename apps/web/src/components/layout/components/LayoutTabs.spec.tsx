import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "../../../../test/util/test-utils";
import { LayoutTabsRaw } from "./LayoutTabs";

/**
 * @file Spec of the plain tabs of a layout. A tab is chosen by its id. `defaultTab` names the tab
 * that opens first, and without it (or with an unknown id) the first tab opens. A tab can show an
 * icon ligature in front of its label. By default all panels stay mounted and the closed ones are
 * only hidden, so fields in a closed tab still count for the form (error badges, for example).
 * With `onlyActivePanel` only the open panel is mounted, so a hidden panel does not keep working
 * in the background. Stored layouts can hold two tabs with the same id, and both must still open.
 * Two panels with the same kind of content never share state.
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const TABS = [
    { id: "info", label: "Info", icon: "info", children: <p>Info panel</p> },
    { id: "settings", label: "Configuration", icon: "tune", children: <p>Settings panel</p> },
    { id: "plain", label: "Plain", children: <p>Plain panel</p> },
];

describe("LayoutTabsRaw", () => {
    it("opens the tab that defaultTab names", () => {
        render(<LayoutTabsRaw label="tabs" tabs={TABS} defaultTab="settings" />);
        expect(screen.getByText("Settings panel")).toBeTruthy();
        expect(screen.getByRole("tab", { name: /Configuration/ }).getAttribute("aria-selected")).toBe("true");
    });

    it("opens the first tab without defaultTab or with an unknown one", () => {
        const { unmount } = render(<LayoutTabsRaw label="tabs" tabs={TABS} />);
        expect(screen.getByText("Info panel")).toBeTruthy();
        unmount();

        render(<LayoutTabsRaw label="tabs" tabs={TABS} defaultTab="gone" />);
        expect(screen.getByText("Info panel")).toBeTruthy();
    });

    it("shows the icon of a tab as a ligature in front of the label", () => {
        render(<LayoutTabsRaw label="tabs" tabs={TABS} />);
        const settingsTab = screen.getByRole("tab", { name: /Configuration/ });
        expect(settingsTab.textContent).toBe("tuneConfiguration");
        expect(screen.getByRole("tab", { name: "Plain" }).textContent).toBe("Plain");
    });

    it("keeps all panels mounted by default and only hides the closed ones", () => {
        render(<LayoutTabsRaw label="tabs" tabs={TABS} />);
        const panelOf = (text: string) => screen.getByText(text).closest("[role=tabpanel]");
        expect(panelOf("Info panel")?.hasAttribute("hidden")).toBe(false);
        expect(panelOf("Settings panel")?.hasAttribute("hidden")).toBe(true);
        expect(panelOf("Plain panel")?.hasAttribute("hidden")).toBe(true);

        fireEvent.click(screen.getByRole("tab", { name: /Configuration/ }));
        expect(panelOf("Settings panel")?.hasAttribute("hidden")).toBe(false);
        expect(panelOf("Info panel")?.hasAttribute("hidden")).toBe(true);
    });

    it("mounts only the open panel with onlyActivePanel and switches by click", () => {
        render(<LayoutTabsRaw label="tabs" tabs={TABS} onlyActivePanel />);
        expect(screen.getByText("Info panel")).toBeTruthy();
        expect(screen.queryByText("Settings panel")).toBeNull();
        expect(screen.queryByText("Plain panel")).toBeNull();

        fireEvent.click(screen.getByRole("tab", { name: /Configuration/ }));
        expect(screen.getByText("Settings panel")).toBeTruthy();
        expect(screen.queryByText("Info panel")).toBeNull();
    });

    it("goes back to the default tab when the open tab goes away", () => {
        const { rerender } = render(<LayoutTabsRaw label="tabs" tabs={TABS} />);
        fireEvent.click(screen.getByRole("tab", { name: /Configuration/ }));
        expect(screen.getByText("Settings panel")).toBeTruthy();

        rerender(<LayoutTabsRaw label="tabs" tabs={TABS.filter((tab) => tab.id !== "settings")} />);
        expect(screen.getByText("Info panel")).toBeTruthy();
    });

    it("opens each of two tabs that share an id", () => {
        const twins = [
            { id: "tab-1", label: "Data", children: <p>Data panel</p> },
            { id: "tab-1", label: "Timeline", children: <p>Timeline panel</p> },
        ];
        render(<LayoutTabsRaw label="tabs" tabs={twins} defaultTab="tab-1" onlyActivePanel />);
        expect(screen.getByText("Data panel")).toBeTruthy();

        fireEvent.click(screen.getByRole("tab", { name: "Timeline" }));
        expect(screen.getByText("Timeline panel")).toBeTruthy();
        expect(screen.queryByText("Data panel")).toBeNull();
        expect(screen.getByRole("tab", { name: "Data" }).getAttribute("aria-selected")).toBe("false");
    });

    it("gives each panel its own state, also when two panels hold the same component", () => {
        const Counter = ({ name }: { name: string }) => {
            const [count, setCount] = useState(0);
            return <button onClick={() => setCount(count + 1)}>{`${name} ${count}`}</button>;
        };
        const tabs = [
            { id: "a", label: "A", children: <Counter name="a" /> },
            { id: "b", label: "B", children: <Counter name="b" /> },
        ];
        render(<LayoutTabsRaw label="tabs" tabs={tabs} onlyActivePanel />);
        fireEvent.click(screen.getByRole("button", { name: "a 0" }));
        expect(screen.getByRole("button", { name: "a 1" })).toBeTruthy();

        fireEvent.click(screen.getByRole("tab", { name: "B" }));
        expect(screen.getByRole("button", { name: "b 0" })).toBeTruthy();
    });
});
