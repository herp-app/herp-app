// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, type DialogCloseReason } from "./Dialog";

/**
 * @file Specs of the herp-ui Dialog contract taken over from MUI: closed it renders nothing, open it is a modal dialog named and described by its title and text; Escape calls
 * `onClose` with `escapeKeyDown` unless `disableEscapeKeyDown`; the title's close button calls it with `closeButton`
 * and is absent for `closeButton={false}`, without `onClose` and for `role="alertdialog"`, which
 * renders an alert dialog. `initialFocus` picks the element that gets the focus on open, and
 * `onOpenChangeComplete` reports when opening or closing has finished. `keepMounted` keeps the closed
 * content mounted and hidden, with its state. Rendered with react-dom into jsdom (no Testing Library).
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

    it("moves the focus to the initialFocus element on open instead of the first tabbable one", async () => {
        function Focused() {
            const field = React.useRef<HTMLInputElement>(null);
            return (
                <Dialog open initialFocus={field}>
                    <DialogContent>
                        <button type="button">First</button>
                        <input ref={field} aria-label="Search" />
                    </DialogContent>
                </Dialog>
            );
        }
        await render(<Focused />);
        await vi.waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Search"));
    });

    it("calls onOpenChangeComplete once opening and closing have finished", async () => {
        const onOpenChangeComplete = vi.fn();
        await render(<Dialog open onOpenChangeComplete={onOpenChangeComplete}><DialogContent>Text</DialogContent></Dialog>);
        await vi.waitFor(() => expect(onOpenChangeComplete).toHaveBeenCalledWith(true));
        await render(<Dialog open={false} onOpenChangeComplete={onOpenChangeComplete}><DialogContent>Text</DialogContent></Dialog>);
        await vi.waitFor(() => expect(onOpenChangeComplete).toHaveBeenLastCalledWith(false));
    });

    // A closed dialog with keepMounted keeps its content mounted and hidden: what runs inside keeps
    // its state and goes on, and opening it again shows the same content.
    it("keeps the content mounted and hidden after closing with keepMounted, and drops it without", async () => {
        let mounts = 0;
        function Counter() {
            const [count, setCount] = React.useState(0);
            React.useEffect(() => { mounts += 1; }, []);
            return <button type="button" onClick={() => setCount((value) => value + 1)}>{`Count ${count}`}</button>;
        }
        const dialog = (open: boolean, keepMounted: boolean) => (
            <Dialog open={open} keepMounted={keepMounted}><DialogContent><Counter /></DialogContent></Dialog>
        );
        const counter = () => Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.startsWith("Count"));

        await render(dialog(true, true));
        await React.act(async () => { counter()?.click(); });
        expect(counter()?.textContent).toBe("Count 1");

        await render(dialog(false, true));
        await vi.waitFor(() => expect(counter()?.closest("[hidden]")).not.toBeNull());
        expect(document.querySelector("[role=dialog]")?.hasAttribute("hidden")).toBe(true);

        await render(dialog(true, true));
        await vi.waitFor(() => expect(counter()?.closest("[hidden]")).toBeNull());
        expect(counter()?.textContent).toBe("Count 1");
        expect(mounts).toBe(1);

        await render(dialog(false, true));
        await render(dialog(false, false));
        await vi.waitFor(() => expect(counter()).toBeUndefined());
    });
});
