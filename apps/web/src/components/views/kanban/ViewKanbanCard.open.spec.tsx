import type { IForm, IMenu, ISelectionState, IView } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import { Provider, createStore } from "jotai";

/**
 * @file Pins how a kanban card opens. A click chooses the card for the rail (and a second click
 * lets it go), but only with an editForm. A Cmd/Ctrl click or a middle click opens the first item
 * action in a new tab. In selection mode a click toggles the card and never opens a tab. The click
 * does not reach the column below, whose click closes the rail.
 */

const navigate = vi.hoisted(() => ({ go: vi.fn(), openInNewTab: vi.fn() }));
vi.mock("../../../app/tabs/useTabNavigate", () => ({ default: () => navigate }));
vi.mock("../../../ui/components/DragBox", () => ({ default: () => <span data-testid="drag" /> }));
vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    useT: () => (text: string) => text,
}));

const { viewConfigAtom, viewSelectedAtom, viewSelectionAtom } = await import("../ViewContext");
const { default: ViewKanbanCard } = await import("./ViewKanbanCard");

const CARD = "Content__crm__task.6179165c20b32aa362bfbb01";
const EDIT_FORM = { _hid: "Form.6179165c20b32aa362bfbb02", name: "task" } as unknown as IForm;
const SHOW = { _hid: "Menu.6179165c20b32aa362bfbb03", label: "Show", action: { display: { _hid: "Display.6179165c20b32aa362bfbb04" } } } as unknown as IMenu;
const WORKFLOW = { _hid: "Menu.6179165c20b32aa362bfbb05", label: "Run", action: { workflow: { _hid: "Workflow.6179165c20b32aa362bfbb06" } } } as unknown as IMenu;

function viewOf(kanban: { editForm?: IForm; itemActions?: IMenu[] }): IView {
    return {
        _hid: "View.6179165c20b32aa362bfbb07", name: "board", entity: { fields: {} },
        viewType: { kanban: { weight: { name: "rank" }, columns: { name: "status" }, ...kanban } },
    } as unknown as IView;
}

function renderCard(kanban: { editForm?: IForm; itemActions?: IMenu[] }, selection?: ISelectionState) {
    const store = createStore();
    store.set(viewConfigAtom, viewOf(kanban));
    store.set(viewSelectionAtom, selection);
    const columnClick = vi.fn();
    render(<Provider store={store}>
        <DndContext>
            <div onClick={columnClick}>
                <ViewKanbanCard item={{ _hid: CARD }} column="open">
                    <span>card text</span>
                </ViewKanbanCard>
            </div>
        </DndContext>
    </Provider>);
    // The clickable card is the parent of the content box around the children.
    const card = screen.getByText("card text").parentElement?.parentElement;
    if (!card) throw new Error("no card");
    return { store, card, columnClick };
}

function middleClick(element: HTMLElement) {
    fireEvent(element, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("ViewKanbanCard opens", () => {
    it("chooses the card on a click and lets it go on the next click, with an editForm", () => {
        const { store, card, columnClick } = renderCard({ editForm: EDIT_FORM, itemActions: [SHOW] });
        fireEvent.click(card, { detail: 1 });
        expect(store.get(viewSelectedAtom)).toEqual([CARD]);
        expect(columnClick).not.toHaveBeenCalled();
        fireEvent.click(card, { detail: 1 });
        expect(store.get(viewSelectedAtom)).toEqual([]);
        expect(navigate.openInNewTab).not.toHaveBeenCalled();
        expect(navigate.go).not.toHaveBeenCalled();
    });

    it("does nothing on a click without an editForm", () => {
        const { store, card } = renderCard({ itemActions: [SHOW] });
        fireEvent.click(card, { detail: 1 });
        expect(store.get(viewSelectedAtom)).toEqual([]);
        expect(navigate.go).not.toHaveBeenCalled();
    });

    it("ignores the second click of a double click in the normal mode", () => {
        const { store, card } = renderCard({ editForm: EDIT_FORM });
        fireEvent.click(card, { detail: 1 });
        fireEvent.click(card, { detail: 2 });
        expect(store.get(viewSelectedAtom)).toEqual([CARD]);
    });

    it("opens the first item action in a new tab on a Cmd click, a Ctrl click and a middle click", () => {
        const { store, card } = renderCard({ editForm: EDIT_FORM, itemActions: [SHOW] });
        fireEvent.click(card, { detail: 1, metaKey: true });
        fireEvent.click(card, { detail: 1, ctrlKey: true });
        middleClick(card);
        expect(navigate.openInNewTab).toHaveBeenCalledTimes(3);
        expect(navigate.openInNewTab).toHaveBeenCalledWith(SHOW, { item: { _hid: CARD } });
        expect(store.get(viewSelectedAtom)).toEqual([]);
    });

    it("chooses the card on a Cmd click when the first action opens no page", () => {
        const { store, card } = renderCard({ editForm: EDIT_FORM, itemActions: [WORKFLOW] });
        fireEvent.click(card, { detail: 1, metaKey: true });
        middleClick(card);
        expect(navigate.openInNewTab).not.toHaveBeenCalled();
        expect(store.get(viewSelectedAtom)).toEqual([CARD]);
    });

    it("stops the browser's scroll on a middle press only when a new tab can open", () => {
        const { card } = renderCard({ editForm: EDIT_FORM, itemActions: [SHOW] });
        const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 1 });
        fireEvent(card, press);
        expect(press.defaultPrevented).toBe(true);
        cleanup();

        const { card: noAction } = renderCard({ editForm: EDIT_FORM });
        const plain = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 1 });
        fireEvent(noAction, plain);
        expect(plain.defaultPrevented).toBe(false);
    });

    it("toggles the card in selection mode and never opens a tab", () => {
        const { store, card } = renderCard({ editForm: EDIT_FORM, itemActions: [SHOW] }, { options: {}, host: false });
        fireEvent.click(card, { detail: 1, metaKey: true });
        expect(navigate.openInNewTab).not.toHaveBeenCalled();
        expect(store.get(viewSelectedAtom)).toEqual([CARD]);
        fireEvent.click(card, { detail: 1 });
        expect(store.get(viewSelectedAtom)).toEqual([]);
        middleClick(card);
        expect(navigate.openInNewTab).not.toHaveBeenCalled();
    });

    it("selects a card on a click in selection mode also without an editForm", () => {
        const { store, card } = renderCard({}, { options: {}, host: false });
        act(() => { fireEvent.click(card, { detail: 1 }); });
        expect(store.get(viewSelectedAtom)).toEqual([CARD]);
    });
});
