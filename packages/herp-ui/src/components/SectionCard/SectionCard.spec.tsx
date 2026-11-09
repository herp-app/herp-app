// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityRail } from "../ActivityRail/ActivityRail";
import { Chip } from "../Chip/Chip";
import { FactCell, FactStrip } from "../FactStrip/FactStrip";
import { FieldRow } from "../FieldRow/FieldRow";
import { SectionCard } from "./SectionCard";

/**
 * @file Specs of the detail page parts: SectionCard folds through its chevron (or custom toggle icons,
 * or its title when the toggle is hidden) and reports it, FieldRow
 * names its input with a real label in edit mode, FactCell shows an en dash for an empty value and
 * its lock, ActivityRail switches to the strip and back, Chip resolves colours and its remove button.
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

describe("ActivityRail", () => {
    it("asks to collapse and to expand", () => {
        const onCollapse = vi.fn();
        render(<ActivityRail title="Activity" count={3} onCollapse={onCollapse} collapseLabel="Hide activity" expandLabel="Show activity" />);
        React.act(() => button("Hide activity").click());
        expect(onCollapse).toHaveBeenLastCalledWith(true);
        render(<ActivityRail title="Activity" count={3} collapsed onCollapse={onCollapse} collapseLabel="Hide activity" expandLabel="Show activity" />);
        expect(container.querySelector("aside")?.dataset.collapsed).toBe("");
        React.act(() => button("Show activity").click());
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
