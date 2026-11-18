// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Alert, AlertTitle } from "./Alert";

/**
 * @file Specs of the herp-ui Alert contract: errors and warnings use `role="alert"`, info and success
 * `role="status"`; the close button calls `onClose` and is named by `closeText`; `icon={false}` drops
 * the icon. Rendered with react-dom into jsdom (no Testing Library).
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

describe("Alert", () => {
    it("announces errors and warnings at once, info and success politely", async () => {
        await render(
            <>
                <Alert severity="error">e</Alert>
                <Alert severity="warning">w</Alert>
                <Alert severity="info">i</Alert>
                <Alert severity="success">s</Alert>
            </>,
        );
        const roles = Array.from(container.children).map((element) => element.getAttribute("role"));
        expect(roles).toEqual(["alert", "alert", "status", "status"]);
    });

    it("calls onClose from its close button, named by closeText", async () => {
        const onClose = vi.fn();
        await render(<Alert severity="info" onClose={onClose} closeText="Schließen"><AlertTitle>T</AlertTitle>Text</Alert>);
        const button = container.querySelector("button");
        expect(button?.getAttribute("aria-label")).toBe("Schließen");
        await React.act(async () => {
            button?.click();
        });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("drops the icon for icon={false}", async () => {
        await render(<Alert severity="success" icon={false}>Saved</Alert>);
        expect(container.querySelector("[aria-hidden=true]")).toBeNull();
        expect(container.textContent).toBe("Saved");
    });
});
