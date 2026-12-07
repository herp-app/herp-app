// @vitest-environment jsdom
import type { ReactNode } from "react";
import type { IField, ISchema, IValues, IView, IViewTable } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";

/**
 * @file Spec that a table row resolves the context pills of a column's prefix and suffix against
 * its own record: each row shows the code of the article it references, not the record of the
 * scope around the view, also inside a record display.
 */

vi.mock("../../translation/Translation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../translation/Translation")>()),
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

vi.mock("../../../app/tabs/useTabNavigate", () => ({
    default: () => ({ go: () => undefined, openInNewTab: () => undefined }),
}));

const { default: ViewTableRow } = await import("./ViewTableRow");
const { viewConfigAtom } = await import("../ViewContext");
const { DataContextProvider, useDataContextSet } = await import("../../../app/dataContext/DataContext");
const { queryClient } = await import("../../../utils/queryClient");

const ARTICLE_A = "Content__shop__articles.6b0530446ace1f78f83d8650";
const ARTICLE_B = "Content__shop__articles.6b0530446ace1f78f83d8651";
const ARTICLE_HOST = "Content__shop__articles.6b0530446ace1f78f83d8652";

const articleField = {
    _hid: "Field__reference.6b0530446ace1f78f83d8653", type: "field", name: "article", label: "Article", fieldType: "reference",
    reference: { type: "Content__shop__articles" },
} as unknown as IField;
const titleField = {
    _hid: "Field__string.6b0530446ace1f78f83d8654", type: "field", name: "title", label: "Title", fieldType: "string",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    options: { prefix: "{{context(contentValues:/article/code;defaultValue:Could not resolve contentValues:/article/code )}}-" },
} as unknown as IField;
const fields = { article: articleField, title: titleField } as unknown as ISchema;

const table = { columns: [{ field: titleField }] } as unknown as IViewTable;
const view = { _hid: "View.6b0530446ace1f78f83d8655", entity: { fields } } as unknown as IView;

const ROWS = [
    { _hid: "Content__shop__variants.6b0530446ace1f78f83d8656", article: ARTICLE_A, title: "Red" },
    { _hid: "Content__shop__variants.6b0530446ace1f78f83d8657", article: ARTICLE_B, title: "Blue" },
] as unknown as IValues[];

/** The record of a display around the view: it references another article. */
function HostRecord() {
    const [setContext] = useDataContextSet("contentValues");
    useEffect(() => {
        setContext({ _hid: "", article: ARTICLE_HOST } as unknown as IValues, fields);
    }, [setContext]);
    return null;
}

function renderRows(host: boolean) {
    const store = createStore();
    store.set(viewConfigAtom, view);
    const rows = <table><tbody>{ROWS.map((row) => <ViewTableRow key={String(row._hid)} view={view} table={table} row={row} />)}</tbody></table>;
    return render(<QueryClientProvider client={queryClient}>
        <Provider store={store}>
            <DataContextProvider contextName="host" parent>
                {host && <HostRecord />}
                {rows}
            </DataContextProvider>
        </Provider>
    </QueryClientProvider>);
}

/** The text of each body row. */
function rowTexts(container: HTMLElement): string[] {
    return Array.from(container.querySelectorAll("tbody tr")).map((row) => row.textContent ?? "");
}

queryClient.setQueryData([`/content/shop/articles/${ARTICLE_A}`], { _hid: ARTICLE_A, code: "ART-A" });
queryClient.setQueryData([`/content/shop/articles/${ARTICLE_B}`], { _hid: ARTICLE_B, code: "ART-B" });
queryClient.setQueryData([`/content/shop/articles/${ARTICLE_HOST}`], { _hid: ARTICLE_HOST, code: "ART-HOST" });

afterEach(() => cleanup());

describe("<ViewTableRow> prefix pills", () => {
    it("shows the article code of each row on its own page", async () => {
        const { container } = renderRows(false);
        await waitFor(() => expect(rowTexts(container)).toEqual(["ART-A-Red", "ART-B-Blue"]));
    });

    it("shows the article code of each row, not the one of the record around the view", async () => {
        const { container } = renderRows(true);
        await waitFor(() => expect(rowTexts(container)).toEqual(["ART-A-Red", "ART-B-Blue"]));
    });
});
