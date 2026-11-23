// @vitest-environment jsdom
import type { IMenu, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * @file Specs of an entry's right-click (`EntryContextMenu`): it opens the entry's actions, the same
 * items as its ⋮ menu; a right-click on a link in the entry keeps the browser's menu; without actions
 * or while disabled the entry stays as it is. An action that opens a page (a link) carries "open in
 * new tab" and "open in split" at the end of its row: they open the page there and nowhere else, an
 * action that opens no page has none, and `openInActions={false}` switches them off.
 */

const mainClick = vi.fn<(menuHid: string) => void>();
const openInNewTab = vi.fn<(menu: IMenu, opts?: { item?: { _hid: string } }) => void>();
const openInSplit = vi.fn<(menu: IMenu, opts?: { item?: { _hid: string } }) => void>();

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
// The real MenuAction wraps its item in a box whose click opens the page in the same tab.
vi.mock("../menus/MenuAction", () => ({
    default: ({ children, menu }: { children: ReactNode; menu: IMenu }) => <div onClick={() => mainClick(String(menu._hid))}>{children}</div>,
}));
vi.mock("../menus/actions/DeleteAction", () => ({ default: () => null }));
vi.mock("../../app/dataContext/DataContext", () => ({ useDataContextById: () => undefined }));
vi.mock("../../app/tabs/useTabNavigate", () => ({ default: () => ({ openInNewTab, openInSplit }) }));

const { EntryContextMenu } = await import("./entryActions");

const ITEM = { _hid: "Content__shop__orders.6526b7e0f1c2a3b4c5d6e740" } as IValues;
const ACTIONS = [
    { _hid: "Menu.6526b7e0f1c2a3b4c5d6e741", label: "Edit", icon: "edit" },
    { _hid: "Menu.6526b7e0f1c2a3b4c5d6e742", label: "Delete", icon: "delete" },
] as unknown as IMenu[];

/** A page (link), a page with a prefill (its values travel through the source tab), a workflow and a delete. */
const SHOW = { _hid: "Menu.6526b7e0f1c2a3b4c5d6e743", label: "Show", icon: "visibility", action: { display: { _hid: "Display.6526b7e0f1c2a3b4c5d6e750" } } } as unknown as IMenu;
const COPY = {
    _hid: "Menu.6526b7e0f1c2a3b4c5d6e744", label: "Copy", icon: "content_copy",
    action: { edit: { _hid: "Form.6526b7e0f1c2a3b4c5d6e751" } }, prefill: [{ field: "title", source: "{{context(contentValues:/title)}}" }],
} as unknown as IMenu;
const RUN = { _hid: "Menu.6526b7e0f1c2a3b4c5d6e745", label: "Run", icon: "play_arrow", action: { workflow: { _hid: "Workflow.6526b7e0f1c2a3b4c5d6e752" } } } as unknown as IMenu;
const REMOVE = { _hid: "Menu.6526b7e0f1c2a3b4c5d6e746", label: "Remove", icon: "delete", action: { delete: {} } } as unknown as IMenu;

function Entry({ actions = ACTIONS, disabled = false, openInActions }: { actions?: IMenu[]; disabled?: boolean; openInActions?: boolean }) {
    return <EntryContextMenu actions={actions} item={ITEM} disabled={disabled} openInActions={openInActions}>
        <div data-testid="entry"><span>Order 2026-0142</span><a href="tel:123">call</a></div>
    </EntryContextMenu>;
}

function rightClick(element: HTMLElement) {
    act(() => { fireEvent(element, new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); });
}

/** The menu's items by what a person reads or hears: the label of an icon item, else the text. */
function itemNames(): string[] {
    return screen.getAllByRole("menuitem").map((item) => item.getAttribute("aria-label") ?? item.textContent ?? "");
}

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe("<EntryContextMenu>", () => {
    it("opens the entry's actions on a right-click", () => {
        render(<Entry />);
        rightClick(screen.getByText("Order 2026-0142"));
        expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["editEdit", "deleteDelete"]);
    });

    it("keeps the browser's menu on a link in the entry", () => {
        render(<Entry />);
        rightClick(screen.getByText("call"));
        expect(screen.queryAllByRole("menuitem")).toHaveLength(0);
    });

    it("opens nothing without actions or while disabled", () => {
        render(<><Entry actions={[]} /><Entry disabled /></>);
        screen.getAllByText("Order 2026-0142").forEach(rightClick);
        expect(screen.queryAllByRole("menuitem")).toHaveLength(0);
    });
});

describe("<EntryContextMenu> open in new tab / split", () => {
    it("offers both behind an action that opens a page, and behind no other action", () => {
        render(<Entry actions={[SHOW, COPY, RUN, REMOVE]} />);
        rightClick(screen.getByText("Order 2026-0142"));
        expect(itemNames()).toEqual([
            "visibilityShow", "Open in new tab", "Open in split",
            "content_copyCopy",
            "play_arrowRun",
            "deleteRemove",
        ]);
    });

    it("opens the page in a new tab for this entry, and not in the same tab too", () => {
        render(<Entry actions={[SHOW]} />);
        rightClick(screen.getByText("Order 2026-0142"));
        act(() => { fireEvent.click(screen.getByRole("menuitem", { name: "Open in new tab" })); });
        expect(openInNewTab).toHaveBeenCalledTimes(1);
        expect(openInNewTab).toHaveBeenCalledWith(SHOW, { item: ITEM });
        expect(openInSplit).not.toHaveBeenCalled();
        expect(mainClick).not.toHaveBeenCalled();
    });

    it("opens the page in a split for this entry, and not in the same tab too", () => {
        render(<Entry actions={[SHOW]} />);
        rightClick(screen.getByText("Order 2026-0142"));
        act(() => { fireEvent.click(screen.getByRole("menuitem", { name: "Open in split" })); });
        expect(openInSplit).toHaveBeenCalledTimes(1);
        expect(openInSplit).toHaveBeenCalledWith(SHOW, { item: ITEM });
        expect(openInNewTab).not.toHaveBeenCalled();
        expect(mainClick).not.toHaveBeenCalled();
    });

    it("still opens the page in the same tab on the action itself", () => {
        render(<Entry actions={[SHOW]} />);
        rightClick(screen.getByText("Order 2026-0142"));
        act(() => { fireEvent.click(screen.getByText("Show")); });
        expect(mainClick).toHaveBeenCalledWith(SHOW._hid);
        expect(openInNewTab).not.toHaveBeenCalled();
    });

    it("offers neither when they are switched off", () => {
        render(<Entry actions={[SHOW]} openInActions={false} />);
        rightClick(screen.getByText("Order 2026-0142"));
        expect(itemNames()).toEqual(["visibilityShow"]);
    });
});
