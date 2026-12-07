import type { ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useEffect } from "react";
import { DataContextProvider, useDataContextSet } from "./DataContext";
import { queryClient } from "../../utils/queryClient";
import useResolvedText from "./useResolvedText";

/**
 * @file Spec of useResolvedText: one text with context pills, resolved against the data context.
 * Plain text passes through without a data context. A pill gives its value as text, also a number
 * or a list. An `error:` pill without a value gives no text and never throws. `loading` is true
 * while a key of a pill is published by no scope, or no scope is there at all, and while a record a
 * pill follows still loads. A record that cannot be loaded ends the waiting: the pill shows its
 * default value.
 */

const ARTICLE = "Content__shop__articles.6b0530446ace1f78f83d8610";
const SCHEMA = {
    article: { _hid: "Field__reference.6b0530446ace1f78f83d8611", type: "field", name: "article", label: "Article", fieldType: "reference", reference: { type: "Content__shop__articles" } },
    unit: { _hid: "Field__string.6b0530446ace1f78f83d8612", type: "field", name: "unit", label: "Unit", fieldType: "string" },
} as unknown as ISchema;

const VALUES = { _hid: "", article: ARTICLE, unit: "kg", amount: 3, tags: ["a", "b"] } as unknown as IValues;

/** Publishes one key into the scope it sits in. */
function Publish({ contextKey, values }: { contextKey: string; values: IValues }) {
    const [setContext] = useDataContextSet(contextKey);
    useEffect(() => {
        setContext(values, SCHEMA);
    }, [setContext, values]);
    return null;
}

function Text({ text }: { text?: string }) {
    const resolved = useResolvedText(text);
    return <span data-testid="text" data-loading={resolved.loading ? "yes" : "no"}>{resolved.text ?? "<none>"}</span>;
}

function renderInStore(element: ReactNode) {
    return render(<Provider store={createStore()}>{element}</Provider>);
}

function inForm(text: string, values: IValues = VALUES) {
    return renderInStore(
        <DataContextProvider contextName="form" parent>
            <Publish contextKey="formValues" values={values} />
            <Text text={text} />
        </DataContextProvider>,
    );
}

afterEach(() => {
    cleanup();
    queryClient.clear();
});

describe("useResolvedText", () => {
    it("passes plain text through without a data context, and is not loading", () => {
        const { getByTestId } = renderInStore(<Text text="pcs" />);
        expect(getByTestId("text").textContent).toBe("pcs");
        expect(getByTestId("text").getAttribute("data-loading")).toBe("no");
    });

    it("gives no text for no text", () => {
        const { getByTestId } = renderInStore(<Text />);
        expect(getByTestId("text").textContent).toBe("<none>");
    });

    it("resolves a pill in a form through the contentValues alias", async () => {
        const { getByTestId } = inForm("per {{context(contentValues:/unit;defaultValue:-)}}");
        await waitFor(() => expect(getByTestId("text").textContent).toBe("per kg"));
        expect(getByTestId("text").getAttribute("data-loading")).toBe("no");
    });

    it("gives a number and a list of a single pill as text", async () => {
        const amount = inForm("{{context(formValues:/amount;defaultValue:)}}");
        await waitFor(() => expect(amount.getByTestId("text").textContent).toBe("3"));
        cleanup();
        const tags = inForm("{{context(formValues:/tags;defaultValue:)}}");
        await waitFor(() => expect(tags.getByTestId("text").textContent).toBe("a, b"));
    });

    it("gives no text for an error pill without a value, and is done", async () => {
        const { getByTestId } = inForm("{{context(formValues:/missing;error:Missing)}}");
        await waitFor(() => expect(getByTestId("text").getAttribute("data-loading")).toBe("no"));
        expect(getByTestId("text").textContent).toBe("<none>");
    });

    it("is loading while no scope publishes the key, and shows the default value", async () => {
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="form" parent>
                <Text text="{{context(formValues:/unit;defaultValue:-)}}" />
            </DataContextProvider>,
        );
        await waitFor(() => expect(getByTestId("text").textContent).toBe("-"));
        expect(getByTestId("text").getAttribute("data-loading")).toBe("yes");
    });

    it("is loading for an error pill while no scope publishes its key", async () => {
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="form" parent>
                <Text text="{{context(formValues:/unit;error:)}}" />
            </DataContextProvider>,
        );
        await waitFor(() => expect(getByTestId("text").getAttribute("data-loading")).toBe("yes"));
        expect(getByTestId("text").textContent).toBe("<none>");
    });

    it("shows the default value of a pill whose record cannot be loaded, and is done", async () => {
        queryClient.setQueryDefaults([`/content/shop/articles/${ARTICLE}`], { queryFn: () => Promise.reject(new Error("Forbidden")) });
        const { getByTestId } = inForm("Code {{context(formValues:/article/code;defaultValue:unknown)}}");
        await waitFor(() => expect(getByTestId("text").textContent).toBe("Code unknown"));
        expect(getByTestId("text").getAttribute("data-loading")).toBe("no");
    });

    it("shows nothing for the placeholder of a pill whose record cannot be loaded, and is done", async () => {
        queryClient.setQueryDefaults([`/content/shop/articles/${ARTICLE}`], { queryFn: () => Promise.reject(new Error("Forbidden")) });
        const { getByTestId } = inForm("{{context(formValues:/article/code;defaultValue:Could not resolve formValues:/article/code )}}");
        await waitFor(() => expect(getByTestId("text").getAttribute("data-loading")).toBe("no"));
        expect(getByTestId("text").textContent).toBe("<none>");
    });

    it("is loading while the record a pill follows still loads", async () => {
        queryClient.setQueryDefaults([`/content/shop/articles/${ARTICLE}`], { queryFn: () => new Promise<never>(() => undefined) });
        const { getByTestId } = inForm("Code {{context(formValues:/article/code;defaultValue:unknown)}}");
        await waitFor(() => expect(getByTestId("text").getAttribute("data-loading")).toBe("yes"));
        expect(getByTestId("text").textContent).toBe("<none>");
    });

    it("is loading for an error pill while the record it follows still loads", async () => {
        queryClient.setQueryDefaults([`/content/shop/articles/${ARTICLE}`], { queryFn: () => new Promise<never>(() => undefined) });
        const { getByTestId } = inForm("{{context(formValues:/article/code;error:)}}");
        await waitFor(() => expect(getByTestId("text").getAttribute("data-loading")).toBe("yes"));
        expect(getByTestId("text").textContent).toBe("<none>");
    });

    it("is done for an error pill whose record cannot be loaded", async () => {
        queryClient.setQueryDefaults([`/content/shop/articles/${ARTICLE}`], { queryFn: () => Promise.reject(new Error("Forbidden")) });
        const { getByTestId } = inForm("{{context(formValues:/article/code;error:)}}");
        await new Promise((resolve) => setTimeout(resolve, 50));
        await waitFor(() => expect(getByTestId("text").getAttribute("data-loading")).toBe("no"));
        expect(getByTestId("text").textContent).toBe("<none>");
    });

    it("is loading for a pill outside of every data context", () => {
        const { getByTestId } = renderInStore(<Text text="{{context(formValues:/unit;defaultValue:-)}}" />);
        expect(getByTestId("text").getAttribute("data-loading")).toBe("yes");
        expect(getByTestId("text").textContent).toBe("<none>");
    });
});
