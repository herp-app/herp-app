// @vitest-environment jsdom
import type { ReactNode } from "react";
import type { IField, IView, IViewTable } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Specs of the sorting in the table head: a click sorts a column by its field, and a column
 * of a composite field with a sort part (a date range by its start, a measure by its base amount)
 * by that part, read from the herp-types composite table. The sorted column shows its direction, and a second click flips it.
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const { default: ViewTableHead } = await import("./ViewTableHead");
const { viewConfigAtom, viewQueryAtom } = await import("../ViewContext");

const rangeField = { _hid: "Field__dateRange.6b05f0000000000000000011", name: "range", label: "Range", fieldType: "dateRange" } as unknown as IField;
const titleField = { _hid: "Field__string.6b05f0000000000000000012", name: "title", label: "Title", fieldType: "string" } as unknown as IField;
const measureField = { _hid: "Field__measure.6b05f0000000000000000013", name: "weight", label: "Weight", fieldType: "measure" } as unknown as IField;

const table = {
    columns: [{ field: rangeField }, { field: titleField }, { field: measureField }],
} as unknown as IViewTable;

const view = {
    _hid: "View.6b05f0000000000000000014",
    entity: { fields: { range: rangeField, title: titleField, weight: measureField } },
} as unknown as IView;

type Store = ReturnType<typeof createStore>;

/** Renders the head and gives the sort button of a column label and the store. */
function renderHead(): { button: (label: string) => HTMLButtonElement; store: Store } {
    const store = createStore();
    store.set(viewConfigAtom, view);
    const { container } = render(<Provider store={store}>
        <table><ViewTableHead table={table} /></table>
    </Provider>);
    const button = (label: string) => {
        // the button also holds its arrow icon, whose ligature is text
        const found = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.startsWith(label));
        if (!found) throw new Error(`no sort button ${label}`);
        return found;
    };
    return { button, store };
}

afterEach(() => cleanup());

describe("<ViewTableHead> sorting", () => {
    it("sorts a date range column by its start", () => {
        const { button, store } = renderHead();
        act(() => { button("Range").click(); });
        expect(store.get(viewQueryAtom).sort).toEqual({ "range.start": 1 });
    });

    it("shows the date range column as sorted and flips it on the next click", () => {
        const { button, store } = renderHead();
        act(() => { button("Range").click(); });
        expect(button("Range").hasAttribute("data-active")).toBe(true);
        act(() => { button("Range").click(); });
        expect(store.get(viewQueryAtom).sort).toEqual({ "range.start": -1 });
    });

    it("sorts a measure column by its base amount", () => {
        const { button, store } = renderHead();
        act(() => { button("Weight").click(); });
        expect(store.get(viewQueryAtom).sort).toEqual({ "weight.baseAmount": 1 });
        expect(button("Weight").hasAttribute("data-active")).toBe(true);
        act(() => { button("Weight").click(); });
        expect(store.get(viewQueryAtom).sort).toEqual({ "weight.baseAmount": -1 });
    });

    it("sorts other columns by the field itself", () => {
        const { button, store } = renderHead();
        act(() => { button("Title").click(); });
        expect(store.get(viewQueryAtom).sort).toEqual({ title: 1 });
    });
});
