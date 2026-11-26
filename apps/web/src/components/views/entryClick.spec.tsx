import type { IMenu, IValues, IView, IViewTable } from "herp-types";
import type { ReactNode } from "react";
import type { ViewColumnComponent } from "./table/viewColumnComponents";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Provider, createStore } from "jotai";

/**
 * @file Specs of the entry click (table row, list + detail entry): a click on the entry opens it,
 * but not a click from a control inside it (a link, a button), from a portal rendered as its React
 * child (a dialog, a menu), or one that ends a text selection inside it (copying). A middle click
 * on the ⋮ button never opens the row in a new tab. A double-click with a selected word still
 * counts, so a picker's double-click keeps working. A right-click keeps the browser's own menu on a
 * link or an input inside the entry and while text inside it is selected (to copy it). A press
 * (pointer down) on a control or in a portal inside the entry is the control's, so it can not start
 * a drag of the entry (isFromControl). A text selection does not count for a press.
 */

const navigate = vi.hoisted(() => ({ go: vi.fn(), openInNewTab: vi.fn(), goToContent: vi.fn() }));
vi.mock("../../app/tabs/useTabNavigate", () => ({ default: () => navigate }));
vi.mock("./viewSelection/useViewSelection", () => ({
    useViewSelection: () => ({
        active: false, single: false, limitReached: false,
        isSelected: () => false, toggle: () => undefined, onEntryClick: () => false,
    }),
}));
vi.mock("./ViewContext", async () => {
    const { atom } = await import("jotai");
    return { viewConfigAtom: atom({ entity: { fields: {} } }) };
});
vi.mock("../displays/DisplayContext", () => ({
    DisplayProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
// A value starting with "tel:" is drawn as a link, like the phone display widget.
vi.mock("../fields/FieldDisplay", () => ({
    default: ({ value }: { value: unknown }) => String(value).startsWith("tel:")
        ? <a href={String(value)}>call</a>
        : <span>{String(value)}</span>,
}));
vi.mock("../../sections/admin/designer/_shared/field/useResolved", () => ({ useResolvedWidget: () => undefined }));
vi.mock("./kanban/ViewKanbanItemActions", () => ({
    default: () => <button type="button" aria-label="Actions">⋮</button>,
}));

const { isFromControl, isOwnEntryClick, keepsBrowserMenu } = await import("./entryClick");
const { default: ViewTableRow } = await import("./table/ViewTableRow");
const { default: ViewListDetailItem } = await import("./listDetail/ViewListDetailItem");

const ROW_HID = "Content__shop__orders.6526b7e0f1c2a3b4c5d6e740";

/** Selects the first `length` characters of the element's text. */
function selectText(element: HTMLElement, length: number) {
    const text = element.firstChild;
    if (!text) throw new Error("no text to select");
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, length);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
}

function middleClick(element: HTMLElement) {
    fireEvent(element, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
}

/** A cell that opens a confirmation in a portal, like the delete column of the asset types. */
function ConfirmCell() {
    const [open, setOpen] = useState(false);
    return <>
        <button type="button" onClick={(event) => { event.stopPropagation(); setOpen(true); }}>Remove</button>
        {open && createPortal(<div role="dialog"><span>Really?</span><button type="button">Cancel</button></div>, document.body)}
    </>;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
    window.getSelection()?.removeAllRanges();
    cleanup();
});

describe("keepsBrowserMenu", () => {
    const opened = vi.fn();

    function Entry() {
        return <div onContextMenu={(event) => opened(keepsBrowserMenu(event))}>
            <span>Ada Lovelace</span>
            <a href="tel:123">call</a>
            <input aria-label="note" />
            <button type="button">Edit</button>
        </div>;
    }

    function rightClick(element: HTMLElement) {
        fireEvent(element, new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    }

    it("leaves a right-click on the entry's text to the entry's menu", () => {
        render(<Entry />);
        rightClick(screen.getByText("Ada Lovelace"));
        rightClick(screen.getByText("Edit"));
        expect(opened.mock.calls).toEqual([[false], [false]]);
    });

    it("keeps the browser's menu on a link, on an input and while text inside the entry is selected", () => {
        render(<Entry />);
        rightClick(screen.getByText("call"));
        rightClick(screen.getByLabelText("note"));
        selectText(screen.getByText("Ada Lovelace"), 3);
        rightClick(screen.getByText("Ada Lovelace"));
        expect(opened.mock.calls).toEqual([[true], [true], [true]]);
    });
});

describe("isOwnEntryClick", () => {
    const open = vi.fn();

    function Entry() {
        return <div role="button" tabIndex={0} onClick={(event) => { if (isOwnEntryClick(event)) open(event.detail); }}>
            <span>Ada Lovelace</span>
            <a href="tel:123">call</a>
            <button type="button">Edit</button>
            <ConfirmCell />
        </div>;
    }

    it("is the entry's for a click on its text, also when the entry itself is a button", () => {
        render(<Entry />);
        fireEvent.click(screen.getByText("Ada Lovelace"), { detail: 1 });
        expect(open).toHaveBeenCalledTimes(1);
    });

    it("is not the entry's for a click on a link or a button inside it", () => {
        render(<Entry />);
        fireEvent.click(screen.getByText("call"), { detail: 1 });
        fireEvent.click(screen.getByText("Edit"), { detail: 1 });
        expect(open).not.toHaveBeenCalled();
    });

    it("is not the entry's for a click in a portal it renders", () => {
        render(<Entry />);
        fireEvent.click(screen.getByText("Remove"), { detail: 1 });
        fireEvent.click(screen.getByText("Really?"), { detail: 1 });
        fireEvent.click(screen.getByText("Cancel"), { detail: 1 });
        expect(open).not.toHaveBeenCalled();
    });

    it("is not the entry's for a click that ends a text selection inside it, but a double-click still is", () => {
        render(<Entry />);
        selectText(screen.getByText("Ada Lovelace"), 3);
        fireEvent.click(screen.getByText("Ada Lovelace"), { detail: 1 });
        expect(open).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText("Ada Lovelace"), { detail: 2 });
        expect(open).toHaveBeenCalledWith(2);
    });

    it("is the entry's while text elsewhere is selected", () => {
        render(<><p>Elsewhere</p><Entry /></>);
        selectText(screen.getByText("Elsewhere"), 4);
        fireEvent.click(screen.getByText("Ada Lovelace"), { detail: 1 });
        expect(open).toHaveBeenCalledTimes(1);
    });
});

describe("isFromControl", () => {
    const press = vi.fn();

    function Entry() {
        return <div role="button" tabIndex={0} onPointerDown={(event) => press(isFromControl(event.currentTarget, event.target))}>
            <span>Ada Lovelace</span>
            <a href="tel:123">call</a>
            <span role="checkbox" aria-checked={false}>pick</span>
            <button type="button">Edit</button>
            <ConfirmCell />
        </div>;
    }

    it("is false for a press on the text of the entry, also when the entry itself is a button, and with text selected", () => {
        render(<Entry />);
        selectText(screen.getByText("Ada Lovelace"), 3);
        fireEvent.pointerDown(screen.getByText("Ada Lovelace"));
        expect(press.mock.calls).toEqual([[false]]);
    });

    it("is true for a press on a link, a checkbox, a button or in a portal the entry renders", () => {
        render(<Entry />);
        for (const text of ["call", "pick", "Edit", "Remove"]) fireEvent.pointerDown(screen.getByText(text));
        fireEvent.click(screen.getByText("Remove"), { detail: 1 });
        fireEvent.pointerDown(screen.getByText("Really?"));
        expect(press.mock.calls).toEqual([[true], [true], [true], [true], [true]]);
    });
});

describe("<ViewTableRow> click", () => {
    const action = { _hid: "Menu.6526b7e0f1c2a3b4c5d6e741", label: "Open", action: { display: "Display.6526b7e0f1c2a3b4c5d6e742" } } as unknown as IMenu;
    const column = (name: string, hex: string) => ({
        field: { _hid: `Field__string.${hex}`, type: "field", fieldType: "string", bundle: "b", name, label: name },
    });
    const table = { rowActions: [action], columns: [column("title", "6526b7e0f1c2a3b4c5d6e743"), column("phone", "6526b7e0f1c2a3b4c5d6e744")] } as unknown as IViewTable;
    const row = { _hid: ROW_HID, title: "Ada", phone: "tel:123" } as unknown as IValues;
    const confirmColumn: ViewColumnComponent = { id: "confirm", header: "", position: "end", component: ConfirmCell };

    function renderRow() {
        return render(<Provider store={createStore()}>
            <table><tbody>
                <ViewTableRow view={{ entity: { fields: {} } } as unknown as IView} table={table} row={row} columnComponents={[confirmColumn]} />
            </tbody></table>
        </Provider>);
    }

    it("opens the first row action on a click in a cell", () => {
        renderRow();
        fireEvent.click(screen.getByText("Ada"), { detail: 1 });
        expect(navigate.go).toHaveBeenCalledWith(action, row);
    });

    it("does not open on a link in a cell, a dialog of a cell, or a text selection", () => {
        renderRow();
        fireEvent.click(screen.getByText("call"), { detail: 1 });
        fireEvent.click(screen.getByText("Remove"), { detail: 1 });
        fireEvent.click(screen.getByText("Cancel"), { detail: 1 });
        selectText(screen.getByText("Ada"), 2);
        fireEvent.click(screen.getByText("Ada"), { detail: 1 });
        expect(navigate.go).not.toHaveBeenCalled();
    });

    it("opens a new tab on a middle click in a cell, not on the ⋮ button", () => {
        renderRow();
        middleClick(screen.getByRole("button", { name: "Actions" }));
        expect(navigate.openInNewTab).not.toHaveBeenCalled();
        middleClick(screen.getByText("Ada"));
        expect(navigate.openInNewTab).toHaveBeenCalledTimes(1);
    });
});

describe("<ViewListDetailItem> click", () => {
    const item = { _hid: ROW_HID } as unknown as IValues;

    it("opens on a click on the entry, not on a link in it or with text selected", () => {
        const onOpen = vi.fn();
        render(<ViewListDetailItem item={item} open={false} onOpen={onOpen}>
            <span>Ada</span>
            <a href="tel:123">call</a>
        </ViewListDetailItem>);
        fireEvent.click(screen.getByText("call"), { detail: 1 });
        selectText(screen.getByText("Ada"), 2);
        fireEvent.click(screen.getByText("Ada"), { detail: 1 });
        expect(onOpen).not.toHaveBeenCalled();

        window.getSelection()?.removeAllRanges();
        fireEvent.click(screen.getByText("Ada"), { detail: 1 });
        expect(onOpen).toHaveBeenCalledWith(ROW_HID);
    });

    it("opens no new tab on a middle click on a link in it", () => {
        render(<ViewListDetailItem item={item} open={false} onOpen={vi.fn()}>
            <a href="tel:123">call</a>
        </ViewListDetailItem>);
        middleClick(screen.getByText("call"));
        expect(navigate.goToContent).not.toHaveBeenCalled();
    });
});
