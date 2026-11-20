// @vitest-environment jsdom
import type { IMenu, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * @file Specs of an entry's right-click (`EntryContextMenu`): it opens the entry's actions, the same
 * items as its ⋮ menu; a right-click on a link in the entry keeps the browser's menu; without actions
 * or while disabled the entry stays as it is.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock("../menus/MenuAction", () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("../menus/actions/DeleteAction", () => ({ default: () => null }));
vi.mock("../../app/dataContext/DataContext", () => ({ useDataContextById: () => undefined }));

const { EntryContextMenu } = await import("./entryActions");

const ITEM = { _hid: "Content__shop__orders.6526b7e0f1c2a3b4c5d6e740" } as IValues;
const ACTIONS = [
    { _hid: "Menu.6526b7e0f1c2a3b4c5d6e741", label: "Edit", icon: "edit" },
    { _hid: "Menu.6526b7e0f1c2a3b4c5d6e742", label: "Delete", icon: "delete" },
] as unknown as IMenu[];

function Entry({ actions = ACTIONS, disabled = false }: { actions?: IMenu[]; disabled?: boolean }) {
    return <EntryContextMenu actions={actions} item={ITEM} disabled={disabled}>
        <div data-testid="entry"><span>Order 2026-0142</span><a href="tel:123">call</a></div>
    </EntryContextMenu>;
}

function rightClick(element: HTMLElement) {
    act(() => { fireEvent(element, new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); });
}

afterEach(() => cleanup());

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
