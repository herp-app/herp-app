// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Section from "../../ui/section/Section";
import { Modal } from "./Modal";
import ModalRoot from "./ModalRoot";
import { RecordWindow, useRecordDockOpen } from "./RecordWindow";
import { clampRecordColumnWidth, RECORD_COLUMN_DEFAULT_WIDTH, RECORD_COLUMN_MIN_WIDTH } from "./RecordDockColumn";

/**
 * @file Spec of the record column (designer 2026-12-04, version E): a record window opened from a
 * page in a tab docks as a column beside the page, the page stays usable; a deeper record stacks in
 * the same column (path, back arrow); closing runs each window's guard; outside a page, or from a
 * centred window, the record window stays a centred window. The page's sidebar learns that a column
 * is open. The column has a width of its own, which the person can change with its handle and which
 * the next column keeps.
 */

vi.mock("../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

afterEach(cleanup);

function renderWithStore(node: ReactNode) {
    return render(<Provider store={createStore()}>{node}<ModalRoot /></Provider>);
}

/** A field that opens a record window, like the reference field's "+". */
function Opener({ label, children, canClose }: { label: string; children?: ReactNode; canClose?: () => boolean }) {
    const [open, setOpen] = useState(false);
    return <>
        <button type="button" onClick={() => setOpen(true)}>open {label}</button>
        <RecordWindow open={open} label={label} onClose={() => setOpen(false)} onApply={() => setOpen(false)} canClose={canClose}>
            <p>{label} form</p>
            {children}
        </RecordWindow>
    </>;
}

function DockState() {
    return <span data-testid="dock-state">{useRecordDockOpen() ? "open" : "closed"}</span>;
}

const page = (node: ReactNode) => <Section rail={<div data-testid="rail" />}><input aria-label="Order note" />{node}<DockState /></Section>;

const dock = () => document.querySelector("[data-record-dock]");

describe("RecordWindow on a page in a tab", () => {
    it("docks as a column beside the page, which stays usable", () => {
        renderWithStore(page(<Opener label="Customer" />));
        expect(dock()).toBeNull();
        fireEvent.click(screen.getByText("open Customer"));
        expect(dock()?.textContent).toContain("Customer form");
        expect(screen.queryByRole("dialog")).toBeNull();
        const note = screen.getByLabelText("Order note") as HTMLInputElement;
        fireEvent.change(note, { target: { value: "side entrance" } });
        expect(note.value).toBe("side entrance");
        expect(screen.getByTestId("dock-state").textContent).toBe("open");
    });

    it("stacks a deeper record in the same column, the back arrow closes only the top", async () => {
        renderWithStore(page(<Opener label="Customer"><Opener label="Address" /></Opener>));
        fireEvent.click(screen.getByText("open Customer"));
        fireEvent.click(screen.getByText("open Address"));
        const column = dock();
        expect(column?.querySelector("[data-record-dock-path]")?.textContent).toMatch(/Customer.*Address/);
        expect(screen.getByText("Address form")).toBeTruthy();
        expect(screen.getByText("Customer form").closest("[hidden]")).not.toBeNull();
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Back" })); });
        expect(screen.queryByText("Address form")).toBeNull();
        expect(screen.getByText("Customer form").closest("[hidden]")).toBeNull();
    });

    it("asks every window's guard before the column closes and stays on a veto", async () => {
        const veto = vi.fn(() => false);
        renderWithStore(page(<Opener label="Customer" canClose={veto} />));
        fireEvent.click(screen.getByText("open Customer"));
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Close" })); });
        expect(veto).toHaveBeenCalled();
        expect(dock()?.textContent).toContain("Customer form");
    });

    it("closes the column and hands the page its sidebar back", async () => {
        renderWithStore(page(<Opener label="Customer" />));
        fireEvent.click(screen.getByText("open Customer"));
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Close" })); });
        expect(dock()).toBeNull();
        expect(screen.getByTestId("dock-state").textContent).toBe("closed");
    });
});

describe("the record column's width", () => {
    it("starts at its own width; the handle on its left edge widens it, and the next column keeps it", async () => {
        renderWithStore(page(<Opener label="Customer" />));
        fireEvent.click(screen.getByText("open Customer"));
        expect((dock() as HTMLElement).style.width).toBe(`${RECORD_COLUMN_DEFAULT_WIDTH}px`);
        const handle = screen.getByRole("separator", { name: "Resize column" });
        fireEvent.keyDown(handle, { key: "ArrowLeft" });
        const widened = RECORD_COLUMN_DEFAULT_WIDTH + 16;
        expect((dock() as HTMLElement).style.width).toBe(`${widened}px`);
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Close" })); });
        fireEvent.click(screen.getByText("open Customer"));
        expect((dock() as HTMLElement).style.width).toBe(`${widened}px`);
    });

    it("never gets narrower than its minimum, and always leaves the page its room", () => {
        expect(clampRecordColumnWidth(100, undefined)).toBe(RECORD_COLUMN_MIN_WIDTH);
        expect(clampRecordColumnWidth(2000, 1400)).toBe(1400 - 480);
        expect(clampRecordColumnWidth(500, 1400)).toBe(500);
        // A row too narrow for both keeps the minimum (the column covers the page there anyway).
        expect(clampRecordColumnWidth(500, 700)).toBe(RECORD_COLUMN_MIN_WIDTH);
    });
});

describe("RecordWindow elsewhere", () => {
    it("stays a centred window outside a page in a tab", () => {
        renderWithStore(<Section><Opener label="Customer" /></Section>);
        fireEvent.click(screen.getByText("open Customer"));
        expect(dock()).toBeNull();
        expect(screen.getByRole("dialog").textContent).toContain("Customer form");
    });

    it("stays a centred window when opened from a centred window", () => {
        renderWithStore(page(<Modal open label="Designer" onClose={() => undefined}><Opener label="Customer" /></Modal>));
        fireEvent.click(screen.getByText("open Customer"));
        expect(dock()).toBeNull();
        expect(screen.getByRole("dialog").textContent).toContain("Customer form");
    });
});
