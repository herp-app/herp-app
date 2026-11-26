// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FieldRow } from "./FieldRow";

/**
 * @file Specs of the herp-ui FieldRow's `labelEnd`: the content sits inside the label cell, ahead of
 * the label text in the markup (it floats to the cell's end, on the first line), and a row without it
 * renders no extra element. Rendered with react-dom into jsdom (no Testing Library).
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

describe("FieldRow labelEnd", () => {
    it("puts the content into the label cell, first, so it floats on the first line", async () => {
        await render(<FieldRow label="Weight" htmlFor="weight" required labelEnd={<b data-end="">J</b>}><input id="weight" /></FieldRow>);
        const label = container.querySelector("label");
        expect(label?.firstElementChild?.querySelector("[data-end]")).not.toBeNull();
        expect(label?.textContent).toBe("JWeight *");
    });

    it("renders no extra element without it", async () => {
        await render(<FieldRow label="Weight">3 g</FieldRow>);
        expect(container.querySelector("[data-label-end]")).toBeNull();
    });
});
