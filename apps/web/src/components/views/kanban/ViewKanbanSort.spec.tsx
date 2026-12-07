// @vitest-environment jsdom
import type { ReactNode } from "react";
import type { IField, IView } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Specs of the kanban sort menu: a field sorts by itself, a composite field with a sort part
 * by that part, read from the herp-types composite table (a date range by its start, a measure by
 * its base amount). The menu shows the sorted date range as the current field, and the direction
 * keeps its sort part.
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const { default: ViewKanbanSort } = await import("./ViewKanbanSort");
const { viewConfigAtom, viewQueryAtom } = await import("../ViewContext");

const rangeField = { _hid: "Field__dateRange.6b05f0000000000000000021", name: "range", label: "Range", fieldType: "dateRange" } as unknown as IField;
const titleField = { _hid: "Field__string.6b05f0000000000000000022", name: "title", label: "Title", fieldType: "string" } as unknown as IField;
const weightField = { _hid: "Field__measure.6b0613ae350948f91e3410df", name: "weight", label: "Weight", fieldType: "measure" } as unknown as IField;
const orderField = { _hid: "Field__number.6b05f0000000000000000023", name: "order", label: "Order", fieldType: "number" } as unknown as IField;

const view = {
    _hid: "View.6b05f0000000000000000024",
    entity: { fields: { range: rangeField, title: titleField, weight: weightField, order: orderField } },
} as unknown as IView;

type Store = ReturnType<typeof createStore>;

/** Renders the sort with the query, opens its menu and gives the store. */
function renderSort(sort?: Record<string, 1 | -1>): Store {
    const store = createStore();
    store.set(viewConfigAtom, view);
    if (sort) store.set(viewQueryAtom, { sort });
    render(<Provider store={store}><ViewKanbanSort orderFieldKey="order" /></Provider>);
    act(() => { screen.getAllByRole("button")[0].click(); });
    return store;
}

/** The menu item with this text. */
function item(name: string): HTMLElement {
    return screen.getByRole("menuitem", { name });
}

afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
});

describe("<ViewKanbanSort>", () => {
    it("sorts a date range field by its start", () => {
        const store = renderSort();
        act(() => { item("Range").click(); });
        expect(store.get(viewQueryAtom).sort).toEqual({ "range.start": 1 });
    });

    it("sorts a measure field by its base amount", () => {
        const store = renderSort();
        act(() => { item("Weight").click(); });
        expect(store.get(viewQueryAtom).sort).toEqual({ "weight.baseAmount": 1 });
    });

    it("sorts other fields by the field itself, the custom order descending", () => {
        const store = renderSort();
        act(() => { item("Title").click(); });
        expect(store.get(viewQueryAtom).sort).toEqual({ title: 1 });
        cleanup();
        document.body.innerHTML = "";
        const second = renderSort();
        act(() => { item("Custom Order").click(); });
        expect(second.get(viewQueryAtom).sort).toEqual({ order: -1 });
    });

    it("shows a date range sorted by its start as the current field and flips its direction", () => {
        const store = renderSort({ "range.start": -1 });
        expect(screen.getByRole("button", { name: "Sort by: Range" })).toBeTruthy();
        expect(item("Range").hasAttribute("data-selected")).toBe(true);
        expect(item("Descending").hasAttribute("data-selected")).toBe(true);
        act(() => { item("Ascending").click(); });
        expect(store.get(viewQueryAtom).sort).toEqual({ "range.start": 1 });
    });
});
