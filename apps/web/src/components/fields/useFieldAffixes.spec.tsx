import type { IField, ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useEffect } from "react";
import { DataContextProvider, useDataContextSet } from "../../app/dataContext/DataContext";
import { queryClient } from "../../utils/queryClient";
import useFieldAffixes from "./useFieldAffixes";

/**
 * @file Spec of useFieldAffixes: the prefix and suffix of a field as text, with their context pills
 * resolved against the data context. Plain text passes through, a pill of the record also works in
 * a form (contentValues served from formValues) and follows a reference into the referenced record.
 * A pill without a value shows its default value, an `error:` pill shows nothing and never throws.
 * The pill picker's "Could not resolve" placeholder is no value, so the affix stays empty, and an
 * `error:` pill only empties its own affix. `loading` tells a widget that an affix still waits.
 */

const ARTICLE = "Content__shop__articles.6b0530446ace1f78f83d8610";
const SCHEMA = {
    article: { _hid: "Field__reference.6b0530446ace1f78f83d8611", type: "field", name: "article", label: "Article", fieldType: "reference", reference: { type: "Content__shop__articles" } },
    unit: { _hid: "Field__string.6b0530446ace1f78f83d8612", type: "field", name: "unit", label: "Unit", fieldType: "string" },
} as unknown as ISchema;

function fieldWith(options: Record<string, unknown>): IField {
    return { _hid: "Field__number.6b0530446ace1f78f83d8613", type: "field", name: "amount", label: "Amount", fieldType: "number", bundle: "Bundle.60225c7f7b6d3248e45a5f00", options } as unknown as IField;
}

/** Publishes one key into the scope it sits in. */
function Publish({ contextKey, values }: { contextKey: string; values: IValues }) {
    const [setContext] = useDataContextSet(contextKey);
    useEffect(() => {
        setContext(values, SCHEMA);
    }, [setContext, values]);
    return null;
}

function Affixes({ field }: { field: IField }) {
    const { prefix, suffix, loading } = useFieldAffixes(field);
    return <span data-testid="affixes" data-loading={loading ? "yes" : "no"}>{`${prefix ?? "<none>"}|${suffix ?? "<none>"}`}</span>;
}

function renderInStore(element: ReactNode) {
    return render(<Provider store={createStore()}>{element}</Provider>);
}

const FORM_VALUES = { _hid: "", article: ARTICLE, unit: "kg" } as unknown as IValues;
// The article never arrives from the network: a test hands it over with setQueryData.
queryClient.setQueryDefaults([`/content/shop/articles/${ARTICLE}`], { queryFn: () => new Promise<never>(() => undefined) });

afterEach(() => {
    cleanup();
    queryClient.clear();
});

describe("useFieldAffixes", () => {
    it("passes plain text through, also without a data context", () => {
        const { getByTestId } = renderInStore(<Affixes field={fieldWith({ prefix: "ca.", suffix: "pcs" })} />);
        expect(getByTestId("affixes").textContent).toBe("ca.|pcs");
    });

    it("gives no affix for a field without options", () => {
        const { getByTestId } = renderInStore(<Affixes field={fieldWith({})} />);
        expect(getByTestId("affixes").textContent).toBe("<none>|<none>");
    });

    it("resolves a pill of the record in a form through the contentValues alias", async () => {
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="form" parent>
                <Publish contextKey="formValues" values={FORM_VALUES} />
                <Affixes field={fieldWith({ prefix: "per", suffix: "{{context(contentValues:/unit;defaultValue:-)}}" })} />
            </DataContextProvider>,
        );
        await waitFor(() => expect(getByTestId("affixes").textContent).toBe("per|kg"));
    });

    it("follows a reference into the referenced record", async () => {
        queryClient.setQueryData([`/content/shop/articles/${ARTICLE}`], { _hid: ARTICLE, code: "ART-7" });
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="display" parent>
                <Publish contextKey="contentValues" values={FORM_VALUES} />
                <Affixes field={fieldWith({ prefix: "{{context(contentValues:/article/code;defaultValue:)}}-" })} />
            </DataContextProvider>,
        );
        await waitFor(() => expect(getByTestId("affixes").textContent).toBe("ART-7-|<none>"));
    });

    it("shows the default value of a pill without a value", async () => {
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="form" parent>
                <Publish contextKey="formValues" values={FORM_VALUES} />
                <Affixes field={fieldWith({ suffix: "{{context(contentValues:/missing;defaultValue:n/a)}}" })} />
            </DataContextProvider>,
        );
        await waitFor(() => expect(getByTestId("affixes").textContent).toBe("<none>|n/a"));
    });

    it("shows nothing for an error pill without a value and does not throw", async () => {
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="form" parent>
                <Publish contextKey="formValues" values={FORM_VALUES} />
                <Affixes field={fieldWith({ prefix: "{{context(contentValues:/missing;error:Missing)}}", suffix: "pcs" })} />
            </DataContextProvider>,
        );
        await waitFor(() => expect(getByTestId("affixes").textContent).toBe("<none>|pcs"));
    });

    it("shows nothing for the picker's placeholder of a pill without a value, and waits for it", async () => {
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="form" parent>
                <Publish contextKey="formValues" values={{ _hid: "" } as unknown as IValues} />
                <Affixes field={fieldWith({ prefix: "{{context(contentValues:/article/code;defaultValue:Could not resolve contentValues:/article/code )}}", suffix: "pcs" })} />
            </DataContextProvider>,
        );
        await waitFor(() => expect(getByTestId("affixes").textContent).toBe("<none>|pcs"));
        expect(getByTestId("affixes").getAttribute("data-loading")).toBe("yes");
    });

    it("keeps the other affix when an error pill finds no value", async () => {
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="form" parent>
                <Publish contextKey="formValues" values={FORM_VALUES} />
                <Affixes field={fieldWith({ prefix: "{{context(contentValues:/missing;error:Missing)}}", suffix: "{{context(contentValues:/unit;defaultValue:-)}}" })} />
            </DataContextProvider>,
        );
        await waitFor(() => expect(getByTestId("affixes").textContent).toBe("<none>|kg"));
    });

    it("is loading while the record a pill follows is not there, and not after", async () => {
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="display" parent>
                <Publish contextKey="contentValues" values={FORM_VALUES} />
                <Affixes field={fieldWith({ prefix: "{{context(contentValues:/article/code;defaultValue:)}}" })} />
            </DataContextProvider>,
        );
        await waitFor(() => expect(getByTestId("affixes").getAttribute("data-loading")).toBe("yes"));
        expect(getByTestId("affixes").textContent).toBe("<none>|<none>");
        queryClient.setQueryData([`/content/shop/articles/${ARTICLE}`], { _hid: ARTICLE, code: "ART-9" });
        await waitFor(() => expect(getByTestId("affixes").textContent).toBe("ART-9|<none>"));
        expect(getByTestId("affixes").getAttribute("data-loading")).toBe("no");
    });

    it("is not loading for plain text", () => {
        const { getByTestId } = renderInStore(<Affixes field={fieldWith({ prefix: "ca." })} />);
        expect(getByTestId("affixes").getAttribute("data-loading")).toBe("no");
    });

    it("is loading while no scope publishes the context key of a pill", async () => {
        const { getByTestId } = renderInStore(
            <DataContextProvider contextName="form" parent>
                <Affixes field={fieldWith({ suffix: "{{context(contentValues:/unit;defaultValue:-)}}" })} />
            </DataContextProvider>,
        );
        expect(getByTestId("affixes").getAttribute("data-loading")).toBe("yes");
        expect(getByTestId("affixes").textContent).toBe("<none>|-");
    });
});
