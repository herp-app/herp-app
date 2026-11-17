// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatePicker } from "./DatePicker";

/**
 * @file Specs of the herp-ui DatePicker contract: the segments follow the locale (de-DE: day, month,
 * year), the label names the date group, a typed complete date is reported as an ISO string and a
 * half-typed one is not, invalid only from `error`, a locked field has no calendar button, and the
 * calendar's month heading opens the years: a year picked shows its month again. Rendered with
 * react-dom into jsdom (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no CSS.escape, which React Aria's popover uses.
(globalThis as unknown as { CSS: { escape: (value: string) => string } }).CSS ??= { escape: (value: string) => value };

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

async function click(element: HTMLElement | null | undefined): Promise<void> {
    await React.act(async () => {
        element?.click();
    });
}

function segments(): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>("[role=spinbutton]"));
}

async function type(segment: HTMLElement | undefined, text: string): Promise<void> {
    if (!segment) {
        throw new Error("no segment");
    }
    await React.act(async () => {
        segment.focus();
    });
    for (const key of text) {
        await React.act(async () => {
            segment.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
            segment.dispatchEvent(new InputEvent("beforeinput", { data: key, inputType: "insertText", bubbles: true, cancelable: true }));
        });
    }
}

describe("DatePicker", () => {
    it("orders the segments by locale and shows the value", async () => {
        await render(<DatePicker label="Delivery date" locale="de-DE" value="2026-11-04" />);
        const parts = segments();
        expect(parts.map((part) => part.getAttribute("data-type"))).toEqual(["day", "month", "year"]);
        expect(parts.map((part) => part.textContent)).toEqual(["04", "11", "2026"]);
        const group = container.querySelector("[role=group]");
        const labelId = group?.getAttribute("aria-labelledby")?.split(" ")[0] ?? "";
        expect(document.getElementById(labelId)?.textContent).toBe("Delivery date");
    });

    it("reports a complete typed date as ISO, a half-typed one not at all", async () => {
        const onValueChange = vi.fn();
        await render(<DatePicker label="Date" locale="de-DE" onValueChange={onValueChange} />);
        await type(segments()[0], "17");
        await type(segments()[1], "11");
        expect(onValueChange).not.toHaveBeenCalled();
        await type(segments()[2], "2026");
        expect(onValueChange).toHaveBeenLastCalledWith("2026-11-17");
    });

    it("switches to the years from the month heading and back with the year picked", async () => {
        const onValueChange = vi.fn();
        await render(<DatePicker label="Date" locale="de-DE" defaultValue="2026-11-04" onValueChange={onValueChange} />);
        await click(container.querySelector("button"));
        const title = () => document.querySelector<HTMLElement>("button[aria-label*='Choose year']");
        expect(title()?.getAttribute("aria-label")).toBe("November 2026, Choose year");
        await click(title());
        const years = Array.from(document.querySelectorAll<HTMLElement>("[role=option]"));
        expect(document.querySelector("[role=option][aria-selected=true]")?.textContent).toBe("2026");
        await click(years.find((year) => year.textContent === "2031"));
        expect(title()?.getAttribute("aria-label")).toBe("November 2031, Choose year");
        const day = Array.from(document.querySelectorAll<HTMLElement>("[role=gridcell] > *")).find((cell) => cell.textContent === "12");
        await click(day);
        expect(onValueChange).toHaveBeenLastCalledWith("2031-11-12");
    });

    it("is invalid only from error and has no calendar button when locked", async () => {
        await render(<DatePicker label="Date" locale="de-DE" value="2026-11-04" locked />);
        expect(container.firstElementChild?.hasAttribute("data-invalid")).toBe(false);
        expect(container.querySelector("button")).toBeNull();
        await render(<DatePicker label="Date" locale="de-DE" value="2026-11-04" error />);
        expect(container.firstElementChild?.hasAttribute("data-invalid")).toBe(true);
        expect(container.querySelector("button")).not.toBeNull();
    });
});
