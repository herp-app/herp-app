// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FlowNode } from "./FlowNode";

/**
 * @file Specs of the herp-ui FlowNode contract: the kind names the icon (tooltip and accessible
 * name) and is not shown as text; the states land as data attributes; an error shows its message
 * under the card. Rendered with react-dom into jsdom (no Testing Library).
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

describe("FlowNode", () => {
    it("names the icon by its kind and shows only the title as text", async () => {
        await render(<FlowNode icon="bolt" color="teal" kind="Trigger" title="Asset created" />);
        const icon = container.querySelector("[role='img']");
        expect(icon?.getAttribute("aria-label")).toBe("Trigger");
        expect(icon?.getAttribute("title")).toBe("Trigger");
        expect(container.textContent).not.toContain("Trigger");
        expect(container.textContent).toContain("Asset created");
    });

    it("marks its accent and states and shows an error under the card", async () => {
        await render(<FlowNode icon="download" color="primary" title="Load position" selected dimmed error="Choose the entity to load." />);
        const node = container.firstElementChild as HTMLElement;
        expect(node.dataset.accent).toBe("primary");
        expect(node.hasAttribute("data-selected")).toBe(true);
        expect(node.hasAttribute("data-dimmed")).toBe(true);
        expect(node.hasAttribute("data-invalid")).toBe(true);
        expect(node.textContent).toContain("Choose the entity to load.");
    });
});
