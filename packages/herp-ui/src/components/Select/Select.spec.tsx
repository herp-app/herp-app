// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Autocomplete } from "../Autocomplete/Autocomplete";
import { Select, type SelectOption } from "./Select";

/**
 * @file Specs of the herp-ui Select and Autocomplete contracts: Select shows the chosen label, offers
 * the options and an optional field's "none" (null), reports the chosen key and puts grouped options
 * under their group's heading; Autocomplete filters
 * by the typed text (unless `filterOptions={false}`), reports the chosen object, and shows the chosen
 * values of `multiple` as named chips. Neither marks itself invalid without `error`. Rendered with
 * react-dom into jsdom (no Testing Library).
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

const UNITS: ReadonlyArray<SelectOption> = [
    { value: "piece", label: "Piece" },
    { value: "metre", label: "Metre" },
    { value: "sheet", label: "Sheet" },
];

function options(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>("[role='option']"));
}

/** An option's text without the check icon's ligature name. */
function optionText(option: HTMLElement): string {
    return (option.textContent ?? "").replace(/^check/, "");
}

async function press(element: Element): Promise<void> {
    await React.act(async () => {
        element.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
        element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        element.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
        element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

describe("Select", () => {
    it("never opens its list while locked, but shows the chosen label", async () => {
        await render(<Select label="Unit" options={UNITS} value="metre" locked />);
        expect(container.textContent).toContain("Metre");
        const trigger = container.querySelector("button");
        if (!trigger) throw new Error("no trigger");
        await press(trigger);
        expect(options()).toEqual([]);
    });

    it("shows the chosen label and is not invalid without error", async () => {
        await render(<Select label="Unit" options={UNITS} value="metre" required />);
        expect(container.textContent).toContain("Metre");
        expect(container.querySelector("[data-invalid]")).toBeNull();
    });

    it("offers the options plus the empty choice and reports the chosen key", async () => {
        const onValueChange = vi.fn();
        await render(<Select label="Unit" options={UNITS} value={null} emptyOption="None" onValueChange={onValueChange} />);
        const trigger = container.querySelector("button");
        if (!trigger) throw new Error("no trigger");
        await press(trigger);
        expect(options().map(optionText)).toEqual(["None", "Piece", "Metre", "Sheet"]);
        const sheet = options().find((option) => optionText(option) === "Sheet");
        if (!sheet) throw new Error("no Sheet option");
        await press(sheet);
        expect(onValueChange).toHaveBeenLastCalledWith("sheet");
    });

    it("puts options with a group under the group's heading, in their order", async () => {
        const grouped: ReadonlyArray<SelectOption> = [
            { value: "f1", label: "Order form", group: "Order management" },
            { value: "f2", label: "Offer form", group: "Order management" },
            { value: "f3", label: "Customer form", group: "crm" },
            { value: "f4", label: "Loose form" },
        ];
        await render(<Select label="Target" options={grouped} value={null} />);
        const trigger = container.querySelector("button");
        if (!trigger) throw new Error("no trigger");
        await press(trigger);
        const groups = Array.from(document.querySelectorAll<HTMLElement>("[role='group']"));
        const named = groups.map((group) => {
            const labelId = group.getAttribute("aria-labelledby");
            const heading = labelId ? document.getElementById(labelId)?.textContent : undefined;
            return [heading, Array.from(group.querySelectorAll<HTMLElement>("[role='option']")).map(optionText)];
        });
        expect(named).toEqual([
            ["Order management", ["Order form", "Offer form"]],
            ["crm", ["Customer form"]],
        ]);
        // An option without a group stays outside any group.
        expect(options().map(optionText)).toEqual(["Order form", "Offer form", "Customer form", "Loose form"]);
    });
});

interface Product {
    id: string;
    name: string;
}

const PRODUCTS: ReadonlyArray<Product> = [
    { id: "p1", name: "Aufkleber bedruckt + laminiert" },
    { id: "p2", name: "Flyer A5" },
    { id: "p3", name: "Roll-up banner" },
];

async function type(input: HTMLInputElement, text: string): Promise<void> {
    await React.act(async () => {
        input.focus();
    });
    await React.act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

/** jsdom does not open the list from typing alone; the arrow button opens it with the typed filter. */
async function openList(): Promise<void> {
    const trigger = container.querySelector<HTMLButtonElement>("button[aria-label='Open list']");
    if (!trigger) throw new Error("no open button");
    await React.act(async () => {
        trigger.click();
    });
}

function input(): HTMLInputElement {
    const found = container.querySelector<HTMLInputElement>("input:not([type='hidden'])");
    if (!found) throw new Error("no input");
    return found;
}

describe("Autocomplete", () => {
    it("filters by the typed text and reports the chosen object", async () => {
        const onChange = vi.fn();
        await render(
            <Autocomplete<Product>
                label="Product"
                options={PRODUCTS}
                getOptionLabel={(product) => product.name}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                value={null}
                onChange={onChange}
                openLabel="Open list"
                clearLabel="Clear"
            />,
        );
        await type(input(), "fly");
        await openList();
        expect(options().map(optionText)).toEqual(["Flyer A5"]);
        await press(options()[0]);
        expect(onChange).toHaveBeenLastCalledWith(PRODUCTS[1]);
    });

    it("leaves filtering to the caller with filterOptions={false}", async () => {
        await render(
            <Autocomplete<Product>
                label="Product"
                options={PRODUCTS}
                getOptionLabel={(product) => product.name}
                filterOptions={false}
                openLabel="Open list"
                clearLabel="Clear"
            />,
        );
        await type(input(), "zzz");
        await openList();
        expect(options()).toHaveLength(3);
    });

    it("shows the chosen values of multiple as named chips", async () => {
        await render(
            <Autocomplete<string>
                label="Roles"
                multiple
                options={["Sale", "Purchase", "Production"]}
                value={["Sale", "Production"]}
                getRemoveLabel={(role) => `Remove ${role}`}
                openLabel="Open list"
                clearLabel="Clear"
            />,
        );
        const removeLabels = Array.from(container.querySelectorAll("[aria-label^='Remove']")).map((element) => element.getAttribute("aria-label"));
        expect(removeLabels).toEqual(["Remove Sale", "Remove Production"]);
    });
});
