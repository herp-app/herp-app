// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, type DialogCloseReason } from "./Dialog";

/**
 * @file Specs of the herp-ui Dialog contract taken over from MUI: closed it renders nothing, open it is a modal dialog named and described by its title and text; Escape calls
 * `onClose` with `escapeKeyDown` unless `disableEscapeKeyDown`; the title's close button calls it with `closeButton`
 * and is absent for `closeButton={false}`, without `onClose` and for `role="alertdialog"`, which
 * renders an alert dialog. Rendered with react-dom into jsdom (no Testing Library).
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

function sample(props: { open: boolean; onClose?: (event: Event, reason: DialogCloseReason) => void; disableEscapeKeyDown?: boolean; closeButton?: boolean; role?: "dialog" | "alertdialog" }) {
    return (
        <Dialog {...props}>
            <DialogTitle>Delete order?</DialogTitle>
            <DialogContent>
                <DialogContentText>This cannot be undone.</DialogContentText>
            </DialogContent>
            <DialogActions><button type="button">Cancel</button></DialogActions>
        </Dialog>
    );
}

async function pressEscape(): Promise<void> {
    const target = document.activeElement ?? document.body;
    await React.act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
}

describe("Dialog", () => {
    it("renders nothing while closed", async () => {
        await render(sample({ open: false }));
        expect(document.querySelector("[role=dialog]")).toBeNull();
    });

    it("is named and described by its title and text when open", async () => {
        await render(sample({ open: true }));
        const dialog = document.querySelector("[role=dialog]");
        expect(dialog).not.toBeNull();
        const title = document.getElementById(dialog?.getAttribute("aria-labelledby") ?? "");
        const text = document.getElementById(dialog?.getAttribute("aria-describedby") ?? "");
        expect(title?.textContent).toBe("Delete order?");
        expect(text?.textContent).toBe("This cannot be undone.");
    });

    it("calls onClose with escapeKeyDown on Escape", async () => {
        const onClose = vi.fn();
        await render(sample({ open: true, onClose }));
        await pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(onClose.mock.calls[0]?.[1]).toBe("escapeKeyDown");
    });

    it("ignores Escape with disableEscapeKeyDown", async () => {
        const onClose = vi.fn();
        await render(sample({ open: true, onClose, disableEscapeKeyDown: true }));
        await pressEscape();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("renders an alert dialog for role alertdialog, without a close button", async () => {
        await render(sample({ open: true, onClose: vi.fn(), role: "alertdialog" }));
        expect(document.querySelector("[role=alertdialog]")).not.toBeNull();
        expect(document.querySelector("[aria-label=Close]")).toBeNull();
    });

    it("closes from the close button in the title with closeButton", async () => {
        const onClose = vi.fn();
        await render(sample({ open: true, onClose }));
        const button = document.querySelector<HTMLButtonElement>("[aria-label=Close]");
        expect(button).not.toBeNull();
        expect(document.querySelector("h2")?.textContent).toBe("Delete order?");
        await React.act(async () => {
            button?.click();
        });
        expect(onClose.mock.calls[0]?.[1]).toBe("closeButton");
    });

    it("shows no close button with closeButton={false} or without onClose", async () => {
        await render(sample({ open: true, onClose: vi.fn(), closeButton: false }));
        expect(document.querySelector("[aria-label=Close]")).toBeNull();
        await render(sample({ open: true }));
        expect(document.querySelector("[aria-label=Close]")).toBeNull();
    });
});
