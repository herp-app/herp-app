// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Radio, RadioGroup, type RadioGroupProps } from "./Radio";

/**
 * @file Specs of the herp-ui RadioGroup and Radio: a group named by its visible label with one
 * checked radio per value, a click on another radio's label reports its value, a description sits
 * under the label and describes its radio, a disabled radio ignores clicks, `row` lays the radios
 * out in a line, and className and ref land on the group's root. Rendered with react-dom into jsdom
 * (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Step = "none" | "menu" | "list";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
});

function renderGroup(props: Partial<RadioGroupProps<Step>> = {}, ref?: React.Ref<HTMLDivElement>): void {
    React.act(() => {
        root.render(
            <RadioGroup<Step> ref={ref} label="Next steps" value="none" onValueChange={vi.fn()} {...props}>
                <Radio value="none" label="No action" />
                <Radio value="menu" label="Create menu point" description="Adds a menu point for this form." />
                <Radio value="list" label="Open the list" disabled />
            </RadioGroup>,
        );
    });
}

function radios(): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>("[role='radio']"));
}

function labelOf(radio: HTMLElement): HTMLLabelElement {
    const label = radio.closest("label");
    if (!label) throw new Error("radio without label");
    return label;
}

function click(element: Element): void {
    React.act(() => {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

describe("RadioGroup", () => {
    it("renders a group named by its label with one checked radio per value", () => {
        renderGroup();
        const group = container.querySelector<HTMLElement>("[role='radiogroup']");
        if (!group) throw new Error("no radiogroup");
        const labelId = group.getAttribute("aria-labelledby");
        expect(labelId ? document.getElementById(labelId)?.textContent : undefined).toBe("Next steps");
        expect(radios().map((radio) => radio.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    });

    it("reports the value of another radio when its label is clicked", () => {
        const onValueChange = vi.fn();
        renderGroup({ onValueChange });
        click(labelOf(radios()[1]));
        expect(onValueChange).toHaveBeenCalledWith("menu");
    });

    it("shows a description under the label and links it to its radio", () => {
        renderGroup();
        const radio = radios()[1];
        const descriptionId = radio.getAttribute("aria-describedby");
        expect(descriptionId ? document.getElementById(descriptionId)?.textContent : undefined).toBe("Adds a menu point for this form.");
        expect(radios()[0].getAttribute("aria-describedby")).toBeNull();
    });

    it("ignores clicks on a disabled radio", () => {
        const onValueChange = vi.fn();
        renderGroup({ onValueChange });
        click(labelOf(radios()[2]));
        expect(onValueChange).not.toHaveBeenCalled();
    });

    it("lays the radios out in a row with row", () => {
        renderGroup({ row: true });
        expect(container.querySelector("[role='radiogroup']")?.hasAttribute("data-row")).toBe(true);
    });

    it("puts className and ref on the group's root", () => {
        const ref = React.createRef<HTMLDivElement>();
        renderGroup({ className: "dialogSpot" }, ref);
        const rootElement = container.firstElementChild;
        expect(rootElement?.classList.contains("dialogSpot")).toBe(true);
        expect(ref.current).toBe(rootElement);
    });
});
