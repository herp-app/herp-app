// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CircularProgress, LinearProgress } from "./Progress";

/**
 * @file Specs of the herp-ui progress contract taken over from MUI: both are a named `progressbar`;
 * determinate they report their value (clamped to 0–100), indeterminate they report none; the
 * circle takes its diameter from `size`. Rendered with react-dom into jsdom (no Testing Library).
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

async function render(element: React.ReactElement): Promise<HTMLElement | null> {
    await React.act(async () => {
        root.render(element);
    });
    return container.querySelector<HTMLElement>("[role=progressbar]");
}

describe("LinearProgress", () => {
    it("reports a determinate value, clamped to 100", async () => {
        const bar = await render(<LinearProgress variant="determinate" value={140} aria-label="Import" />);
        expect(bar?.getAttribute("aria-label")).toBe("Import");
        expect(bar?.getAttribute("aria-valuenow")).toBe("100");
    });

    it("reports no value while indeterminate", async () => {
        const bar = await render(<LinearProgress aria-label="Loading" />);
        expect(bar?.hasAttribute("aria-valuenow")).toBe(false);
    });
});

describe("CircularProgress", () => {
    it("takes its diameter from size and reports a determinate value", async () => {
        const ring = await render(<CircularProgress variant="determinate" value={30} size={20} aria-label="Upload" />);
        expect(ring?.style.width).toBe("20px");
        expect(ring?.getAttribute("aria-valuenow")).toBe("30");
    });
});
