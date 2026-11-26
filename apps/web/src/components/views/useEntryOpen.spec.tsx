import type { IForm, IMenu, ISelectionState } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Tests what the shared card click does beyond the kanban card spec: a view without an edit
 * form can open the first item action as a page on a click (the planner does that). The kanban
 * keeps doing nothing then. In selection mode the click still toggles the card. A view can let a
 * Cmd/Ctrl or middle click without a fitting item action open the record itself in a new tab (the
 * calendar does that, decision 16b).
 */

const navigate = vi.hoisted(() => ({ go: vi.fn(), openInNewTab: vi.fn(), goToContent: vi.fn() }));
vi.mock("../../app/tabs/useTabNavigate", () => ({ default: () => navigate }));

const { viewSelectedAtom, viewSelectionAtom } = await import("./ViewContext");
const { useEntryOpen } = await import("./useEntryOpen");

const CARD = "Content__crm__task.6179165c20b32aa362bfbc01";
const EDIT_FORM = { _hid: "Form.6179165c20b32aa362bfbc02" } as unknown as IForm;
const SHOW = { _hid: "Menu.6179165c20b32aa362bfbc03", label: "Show", action: { display: { _hid: "Display.6179165c20b32aa362bfbc04" } } } as unknown as IMenu;

type CardProps = { editForm?: IForm; itemActions?: IMenu[]; openWithoutForm?: boolean; recordInNewTab?: boolean };

function Card(props: CardProps) {
    const open = useEntryOpen(CARD, props);
    return <div data-testid="card" data-selected={open.isSelected ? "" : undefined} onClick={open.onClick} onAuxClick={open.onAuxClick} onMouseDown={open.onMouseDown}>card</div>;
}

function renderCard(props: CardProps, selection?: ISelectionState) {
    const store = createStore();
    store.set(viewSelectionAtom, selection);
    render(<Provider store={store}><Card {...props} /></Provider>);
    return store;
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("useEntryOpen", () => {
    it("opens the first item action as a page on a click without an edit form, when the view asks for it", () => {
        const store = renderCard({ itemActions: [SHOW], openWithoutForm: true });
        fireEvent.click(screen.getByTestId("card"), { detail: 1 });
        expect(navigate.go).toHaveBeenCalledWith(SHOW, { _hid: CARD });
        expect(store.get(viewSelectedAtom)).toEqual([]);
    });

    it("opens no page on the second click of a double click", () => {
        renderCard({ itemActions: [SHOW], openWithoutForm: true });
        fireEvent.click(screen.getByTestId("card"), { detail: 2 });
        expect(navigate.go).not.toHaveBeenCalled();
    });

    it("opens no page without the option, and chooses the card for the rail with an edit form", () => {
        const store = renderCard({ itemActions: [SHOW] });
        fireEvent.click(screen.getByTestId("card"), { detail: 1 });
        expect(navigate.go).not.toHaveBeenCalled();
        cleanup();

        const withForm = renderCard({ editForm: EDIT_FORM, itemActions: [SHOW], openWithoutForm: true });
        fireEvent.click(screen.getByTestId("card"), { detail: 1 });
        expect(navigate.go).not.toHaveBeenCalled();
        expect(withForm.get(viewSelectedAtom)).toEqual([CARD]);
        expect(screen.getByTestId("card").hasAttribute("data-selected")).toBe(true);
        expect(store.get(viewSelectedAtom)).toEqual([]);
    });

    it("opens no page without an item action", () => {
        renderCard({ openWithoutForm: true });
        fireEvent.click(screen.getByTestId("card"), { detail: 1 });
        expect(navigate.go).not.toHaveBeenCalled();
    });

    it("toggles the card in selection mode, also with the option", () => {
        const store = renderCard({ itemActions: [SHOW], openWithoutForm: true }, { options: {}, host: false });
        fireEvent.click(screen.getByTestId("card"), { detail: 1 });
        expect(navigate.go).not.toHaveBeenCalled();
        expect(store.get(viewSelectedAtom)).toEqual([CARD]);
    });

    it("opens the record in a new tab on a Cmd click without an item action, when the view asks for it", () => {
        renderCard({ editForm: EDIT_FORM, recordInNewTab: true });
        fireEvent.click(screen.getByTestId("card"), { metaKey: true });
        expect(navigate.goToContent).toHaveBeenCalledWith(CARD, { target: "newTab" });
        expect(navigate.openInNewTab).not.toHaveBeenCalled();
    });

    it("opens the record in a new tab on a middle click without an item action, when the view asks for it", () => {
        renderCard({ editForm: EDIT_FORM, recordInNewTab: true });
        fireEvent(screen.getByTestId("card"), new MouseEvent("auxclick", { bubbles: true, button: 1 }));
        expect(navigate.goToContent).toHaveBeenCalledWith(CARD, { target: "newTab" });
    });

    it("keeps the first item action for the new tab when there is one", () => {
        renderCard({ editForm: EDIT_FORM, itemActions: [SHOW], recordInNewTab: true });
        fireEvent.click(screen.getByTestId("card"), { metaKey: true });
        expect(navigate.openInNewTab).toHaveBeenCalled();
        expect(navigate.goToContent).not.toHaveBeenCalled();
    });

    it("does nothing on a Cmd click without an item action and without the option", () => {
        const store = renderCard({ editForm: EDIT_FORM });
        fireEvent.click(screen.getByTestId("card"), { metaKey: true });
        expect(navigate.goToContent).not.toHaveBeenCalled();
        expect(store.get(viewSelectedAtom)).toEqual([CARD]);
    });
});
