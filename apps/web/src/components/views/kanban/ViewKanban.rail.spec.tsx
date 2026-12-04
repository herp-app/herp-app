import type { IEntity, IForm, ISelectionState, IView } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Tests when the kanban view shows the sidebar of a chosen card and when the strip of its rail.
 * One chosen card outside the selection mode opens in the sidebar, with the view's entity and the
 * rail place right of the board. No chosen card, several, or the selection mode keep the strip. A
 * different card gets a fresh sidebar. A view without editForm has no rail at all.
 */

const mounts = vi.hoisted(() => ({ sidebar: 0 }));

// The board and its bars are not under test here.
vi.mock("../viewFilter/ViewFilter", () => ({ default: () => null }));
vi.mock("../viewSelection/ViewSelectionBar", () => ({ default: () => null }));
vi.mock("../viewSelection/ViewSelectionToggle", () => ({ default: () => null }));
vi.mock("../ViewPagination", () => ({ default: () => null }));
vi.mock("./ViewKanbanSort", () => ({ default: () => null }));
vi.mock("./ViewKanbanSettings", () => ({ ViewKanbanSettings: () => null }));
vi.mock("./ViewKanbanBoard", () => ({ default: () => <div data-testid="board" /> }));
// The sidebar and the strip show what they got and put a mark into the rail place.
vi.mock("./ViewKanbanSidebar", async () => {
    const { useEffect } = await import("react");
    const { createPortal } = await import("react-dom");
    return {
        default: ({ form, entity, contentId, railTarget }: { form: IForm; entity: IEntity; contentId: string; railTarget: HTMLElement | null }) => {
            useEffect(() => { mounts.sidebar += 1; }, []);
            return <>
                <div data-testid="sidebar" data-content-id={contentId} data-form={form._hid} data-entity={entity._hid} />
                {railTarget && createPortal(<span data-testid="in-rail">sidebar</span>, railTarget)}
            </>;
        },
    };
});
vi.mock("./ViewKanbanRailStrip", async () => {
    const { createPortal } = await import("react-dom");
    return {
        default: ({ form, target }: { form: IForm; target: HTMLElement | null }) => <>
            <div data-testid="strip" data-form={form._hid} />
            {target && createPortal(<span data-testid="in-rail">strip</span>, target)}
        </>,
    };
});

const { viewSelectedAtom, viewSelectionAtom } = await import("../ViewContext");
const { default: ViewKanban } = await import("./ViewKanban");

const ENTITY = { _hid: "Entity.6179165c20b32aa362bfbae1", type: "entity", name: "task", label: "Task", fields: {} } as unknown as IEntity;
const EDIT_FORM = { _hid: "Form.6179165c20b32aa362bfbae2", type: "form", name: "task", label: "Task", layouts: [] } as unknown as IForm;
const CARD_A = "Content__crm__task.6179165c20b32aa362bfbae3";
const CARD_B = "Content__crm__task.6179165c20b32aa362bfbae4";

function viewOf(editForm?: IForm): IView {
    return {
        _hid: "View.6179165c20b32aa362bfbae5", type: "view", name: "board", label: "Board", entity: ENTITY,
        viewType: { kanban: { _hid: "", weight: { name: "rank" }, columns: { name: "status" }, itemActions: [], ...(editForm ? { editForm } : {}) } },
    } as unknown as IView;
}

function renderKanban(selected: string[], options: { editForm?: IForm; selection?: ISelectionState } = { editForm: EDIT_FORM }) {
    const store = createStore();
    store.set(viewSelectedAtom, selected);
    store.set(viewSelectionAtom, options.selection);
    const result = render(<Provider store={store}><ViewKanban view={viewOf(options.editForm)} /></Provider>);
    return { ...result, store };
}

beforeEach(() => { mounts.sidebar = 0; });
afterEach(() => { cleanup(); });

describe("ViewKanban and its rail", () => {
    it("shows the strip of the editForm's rail in the rail place while no card is chosen", () => {
        renderKanban([]);
        expect(screen.getByTestId("strip").getAttribute("data-form")).toBe(EDIT_FORM._hid);
        expect(screen.queryByTestId("sidebar")).toBeNull();
        const mark = screen.getByTestId("in-rail");
        expect(mark.textContent).toBe("strip");
        expect(screen.getByTestId("board").contains(mark)).toBe(false);
    });

    it("opens the one chosen card in the sidebar, with the editForm, the view's entity and the rail place", () => {
        renderKanban([CARD_A]);
        const sidebar = screen.getByTestId("sidebar");
        expect(sidebar.getAttribute("data-content-id")).toBe(CARD_A);
        expect(sidebar.getAttribute("data-form")).toBe(EDIT_FORM._hid);
        expect(sidebar.getAttribute("data-entity")).toBe(ENTITY._hid);
        expect(screen.queryByTestId("strip")).toBeNull();
        expect(screen.getByTestId("in-rail").textContent).toBe("sidebar");
    });

    it("keeps the strip in the selection mode and while several cards are chosen", () => {
        const selection: ISelectionState = { options: {}, host: false };
        const first = renderKanban([CARD_A], { editForm: EDIT_FORM, selection });
        expect(screen.getByTestId("strip")).toBeTruthy();
        expect(screen.queryByTestId("sidebar")).toBeNull();
        first.unmount();

        renderKanban([CARD_A, CARD_B]);
        expect(screen.getByTestId("strip")).toBeTruthy();
        expect(screen.queryByTestId("sidebar")).toBeNull();
    });

    it("gives another chosen card a fresh sidebar", () => {
        const { store } = renderKanban([CARD_A]);
        expect(mounts.sidebar).toBe(1);
        act(() => { store.set(viewSelectedAtom, [CARD_B]); });
        expect(screen.getByTestId("sidebar").getAttribute("data-content-id")).toBe(CARD_B);
        expect(mounts.sidebar).toBe(2);
    });

    it("has no rail without an editForm, only the board with no rail place, no strip and no sidebar", () => {
        const { container } = renderKanban([CARD_A], {});
        expect(screen.queryByTestId("strip")).toBeNull();
        expect(screen.queryByTestId("sidebar")).toBeNull();
        expect(container.firstElementChild?.children).toHaveLength(1);
    });
});
