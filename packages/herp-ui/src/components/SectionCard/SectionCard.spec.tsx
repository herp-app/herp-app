// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarRail } from "../SidebarRail/SidebarRail";
import { Chip } from "../Chip/Chip";
import { FactCell, FactStrip } from "../FactStrip/FactStrip";
import { FieldRow } from "../FieldRow/FieldRow";
import { SectionCard } from "./SectionCard";

/**
 * @file Specs of the detail page parts: SectionCard folds through its chevron (or custom toggle icons,
 * or its title when the toggle is hidden) and reports it, and with `collapseDisabled` it has
 * nothing to fold with but keeps its content mounted when that changes, FieldRow
 * names its input with a real label in edit mode, FactCell shows an en dash for an empty value and
 * its lock, SidebarRail switches to the strip and back, keeps one section open and opens a section from
 * its strip icon, Chip resolves colours and its remove button.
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

function render(element: React.ReactElement): void {
    React.act(() => {
        root.render(element);
    });
}

function button(label: string): HTMLButtonElement {
    const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    if (!found) throw new Error(`no button "${label}"`);
    return found;
}

describe("SectionCard", () => {
    it("folds through its chevron and reports the new state", () => {
        const onToggle = vi.fn();
        render(<SectionCard title="Pricing" collapsible onToggle={onToggle} collapseLabel="Collapse" expandLabel="Expand"><p>Body</p></SectionCard>);
        React.act(() => button("Collapse").click());
        expect(onToggle).toHaveBeenLastCalledWith(false);
        React.act(() => button("Expand").click());
        expect(onToggle).toHaveBeenLastCalledWith(true);
    });

    it("swaps two custom toggle icons by state and turns a single one", () => {
        render(<SectionCard title="Pricing" collapsible expandedIcon="remove" collapsedIcon="add" collapseLabel="Collapse" expandLabel="Expand" />);
        expect(button("Collapse").textContent).toBe("remove");
        React.act(() => button("Collapse").click());
        expect(button("Expand").textContent).toBe("add");

        render(<SectionCard key="single" title="Pricing" collapsible expandedIcon="arrow_drop_down" collapseLabel="Collapse" expandLabel="Expand" />);
        expect(button("Collapse").dataset.turned).toBe("");
        React.act(() => button("Collapse").click());
        expect(button("Expand").dataset.turned).toBeUndefined();
    });

    it("folds through its title when the toggle is hidden", () => {
        const onToggle = vi.fn();
        render(<SectionCard title="Pricing" collapsible hideToggle onToggle={onToggle} />);
        const buttons = container.querySelectorAll("button");
        expect(buttons).toHaveLength(1);
        expect(buttons[0].closest("h2")?.textContent).toBe("Pricing");
        React.act(() => buttons[0].click());
        expect(onToggle).toHaveBeenLastCalledWith(false);
    });

    it("has no toggle and a plain title while folding is disabled", () => {
        render(<SectionCard title="Pricing" collapsible collapseDisabled collapseLabel="Collapse" expandLabel="Expand"><p>Body</p></SectionCard>);
        expect(container.querySelectorAll("button")).toHaveLength(0);
        render(<SectionCard title="Pricing" collapsible collapseDisabled hideToggle><p>Body</p></SectionCard>);
        expect(container.querySelectorAll("button")).toHaveLength(0);
        expect(container.querySelector("h2")?.textContent).toBe("Pricing");
    });

    it("keeps its content mounted when folding is disabled and enabled again", () => {
        let mounts = 0;
        function Content(): React.ReactElement {
            React.useEffect(() => { mounts += 1; }, []);
            return <p>Body</p>;
        }
        render(<SectionCard title="Pricing" collapsible collapseLabel="Collapse" expandLabel="Expand"><Content /></SectionCard>);
        render(<SectionCard title="Pricing" collapsible collapseDisabled collapseLabel="Collapse" expandLabel="Expand"><Content /></SectionCard>);
        render(<SectionCard title="Pricing" collapsible collapseLabel="Collapse" expandLabel="Expand"><Content /></SectionCard>);
        expect(mounts).toBe(1);
        expect(button("Collapse")).toBeTruthy();
    });

    it("renders the yml variant and the meta", () => {
        render(<SectionCard title="Pricing" variant="bordered" meta="+4 empty" />);
        expect(container.querySelector("section")?.dataset.variant).toBe("bordered");
        expect(container.textContent).toContain("+4 empty");
    });
});

describe("FieldRow", () => {
    it("is a real label of the input in edit mode, plain text when reading", () => {
        render(<FieldRow label="Material" htmlFor="material" required><input id="material" /></FieldRow>);
        expect(container.querySelector("label")?.htmlFor).toBe("material");
        render(<FieldRow label="Material">IP 5701</FieldRow>);
        expect(container.querySelector("label")).toBeNull();
    });
});

describe("FactCell", () => {
    it("shows an en dash for an empty value and a named lock", () => {
        render(<FactStrip><FactCell label="Weight" locked lockedLabel="Locked" /></FactStrip>);
        expect(container.querySelector("dd")?.textContent).toBe("–");
        expect(container.querySelector("[role='img']")?.getAttribute("aria-label")).toBe("Locked");
    });
});

describe("SidebarRail", () => {
    const sections = [
        { id: "activity", title: "Activity", icon: "history", count: 3, children: <p>Events</p> },
        { id: "documents", title: "Documents", icon: "attach_file", count: 2, children: <p>Files</p> },
    ];

    it("asks to collapse and to expand", () => {
        const onCollapse = vi.fn();
        render(<SidebarRail sections={sections} onCollapse={onCollapse} collapseLabel="Hide sidebar" expandLabel="Show sidebar" />);
        React.act(() => button("Hide sidebar").click());
        expect(onCollapse).toHaveBeenLastCalledWith(true);
        render(<SidebarRail sections={sections} collapsed onCollapse={onCollapse} collapseLabel="Hide sidebar" expandLabel="Show sidebar" />);
        expect(container.querySelector("aside")?.dataset.collapsed).toBe("");
        React.act(() => button("Show sidebar").click());
        expect(onCollapse).toHaveBeenLastCalledWith(false);
    });

    it("keeps only one section open", () => {
        const onOpen = vi.fn();
        render(<SidebarRail key="accordion" sections={sections} onOpenSectionChange={onOpen} />);
        expect(container.textContent).toContain("Events");
        expect(container.textContent).not.toContain("Files");
        const documents = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Documents"));
        React.act(() => documents?.click());
        expect(onOpen).toHaveBeenLastCalledWith("documents");
        expect(container.textContent).toContain("Files");
        expect(container.textContent).not.toContain("Events");
    });

    it("opens the rail on the section whose strip icon is pressed", () => {
        const onCollapse = vi.fn();
        const onOpen = vi.fn();
        render(<SidebarRail key="strip" sections={sections} collapsed onCollapse={onCollapse} onOpenSectionChange={onOpen} expandLabel="Show sidebar" />);
        const stripButtons = container.querySelectorAll("aside > button");
        // The first button is the expand button, then one per section.
        React.act(() => (stripButtons[2] as HTMLButtonElement).click());
        expect(onOpen).toHaveBeenLastCalledWith("documents");
        expect(onCollapse).toHaveBeenLastCalledWith(false);
    });
});

describe("Chip", () => {
    it("maps semantic names and other MUI colours onto the palette, and picked colours onto a dot", () => {
        render(<Chip label="Active" color="success" />);
        expect(container.querySelector<HTMLElement>("span")?.dataset.accent).toBe("green");
        render(<Chip label="Custom" color="#ffeb3b" />);
        const picked = container.querySelector<HTMLElement>("span");
        expect(picked?.dataset.picked).toBe("");
        expect(picked?.style.getPropertyValue("--chip-dot")).toBe("#ffeb3b");
    });

    it("removes through its named remove button without clicking the chip", () => {
        const onDelete = vi.fn();
        render(<Chip label="Sale" onDelete={onDelete} deleteLabel="Remove Sale" />);
        React.act(() => button("Remove Sale").click());
        expect(onDelete).toHaveBeenCalledTimes(1);
    });
});
