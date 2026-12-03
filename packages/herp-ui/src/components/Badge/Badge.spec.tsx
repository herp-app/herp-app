// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Badge } from "./Badge";

/**
 * @file Specs of the herp-ui Badge `pulse` contract: a pulsing dot carries `data-pulse` and holds the
 * three wave rings the CSS animates; without `pulse`, or on a count badge, neither the attribute nor
 * the rings exist. Rendered with react-dom into jsdom (no Testing Library).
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

const badge = (): Element | null => container.querySelector("[data-variant]");

describe("Badge pulse", () => {
    it("marks a pulsing dot with data-pulse and gives it three wave rings", async () => {
        await render(<Badge variant="dot" pulse><span>child</span></Badge>);
        expect(badge()?.hasAttribute("data-pulse")).toBe(true);
        expect(badge()?.children.length).toBe(3);
    });

    it("leaves the dot still without pulse", async () => {
        await render(<Badge variant="dot"><span>child</span></Badge>);
        expect(badge()?.hasAttribute("data-pulse")).toBe(false);
        expect(badge()?.children.length).toBe(0);
    });

    it("ignores pulse on a count badge", async () => {
        await render(<Badge badgeContent={3} pulse><span>child</span></Badge>);
        expect(badge()?.hasAttribute("data-pulse")).toBe(false);
        expect(badge()?.textContent).toBe("3");
    });

    it("renders nothing for an invisible pulsing dot", async () => {
        await render(<Badge variant="dot" pulse invisible><span>child</span></Badge>);
        expect(badge()).toBeNull();
    });
});
