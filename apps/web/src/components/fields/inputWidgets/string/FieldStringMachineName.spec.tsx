// @vitest-environment jsdom
import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useEffect } from "react";
import { DataContextProvider, useDataContextSet } from "../../../../app/dataContext/DataContext";
import { queryClient } from "../../../../utils/queryClient";
import FieldStringMachineName from "./FieldStringMachineName";

/**
 * @file Spec of the machine name widget with a context pill in its prefix: the name waits for the
 * resolved prefix. A saved name is not switched to manual mode while the record the pill follows
 * is still loading, a new name is not written without its prefix, and the resolved prefix is
 * cleaned like typed input (only a-zA-Z0-9).
 */

vi.mock("../../../translation/Translation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../translation/Translation")>()),
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

// The label the name is derived from.
vi.mock("../../../forms/formContext/FormContext", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../forms/formContext/FormContext")>()),
    useFormField: () => ({ value: "My Label" }),
}));

const ARTICLE = "Content__shop__articles.6b0530446ace1f78f83d8640";
const SCHEMA = {
    article: { _hid: "Field__reference.6b0530446ace1f78f83d8641", type: "field", name: "article", label: "Article", fieldType: "reference", reference: { type: "Content__shop__articles" } },
} as unknown as ISchema;
const RECORD = { _hid: "", article: ARTICLE } as unknown as IValues;
// The article never arrives from the network: a test hands it over with setQueryData.
queryClient.setQueryDefaults([`/content/shop/articles/${ARTICLE}`], { queryFn: () => new Promise<never>(() => undefined) });

function fieldWith(prefix: string): IFieldString {
    return {
        _hid: "Field__string.6b0530446ace1f78f83d8642", type: "field", fieldType: "string",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "name", label: "Name", options: { prefix },
    } as unknown as IFieldString;
}

/** Publishes the record into the scope it sits in. */
function Publish({ values }: { values: IValues }) {
    const [setContext] = useDataContextSet("contentValues");
    useEffect(() => {
        setContext(values, SCHEMA);
    }, [setContext, values]);
    return null;
}

function renderName(prefix: string, value: string, onChange: (value: unknown) => void, values: IValues = RECORD) {
    const props = {
        value, field: fieldWith(prefix), path: ["name"], onChange, onFocus: () => undefined, onBlur: () => undefined,
        error: undefined, errorShow: false, focusingUsers: [], editedUsers: [],
    } as unknown as IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IValues>>;
    return render(<Provider store={createStore()}>
        <DataContextProvider contextName="record" parent>
            <Publish values={values} />
            <FieldStringMachineName {...props} />
        </DataContextProvider>
    </Provider>);
}

const CODE_PILL = "{{context(contentValues:/article/code;defaultValue:)}}";

afterEach(() => {
    cleanup();
    queryClient.clear();
});

describe("FieldStringMachineName with a pill prefix", () => {
    it("keeps a saved name in auto mode while the record of the prefix loads", async () => {
        const onChange = vi.fn();
        const { container } = renderName(CODE_PILL, "ART7MyLabel", onChange);
        // Give the effects a chance to run before the record is there.
        await new Promise((resolve) => setTimeout(resolve, 20));
        queryClient.setQueryData([`/content/shop/articles/${ARTICLE}`], { _hid: ARTICLE, code: "ART7" });
        await waitFor(() => expect(container.textContent).toContain("ART7MyLabel"));
        expect(container.querySelector("input")).toBeNull();
        expect(onChange).not.toHaveBeenCalledWith("myLabel");
    });

    it("writes a new name only with its resolved prefix", async () => {
        const onChange = vi.fn();
        renderName(CODE_PILL, "", onChange);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(onChange).not.toHaveBeenCalled();
        queryClient.setQueryData([`/content/shop/articles/${ARTICLE}`], { _hid: ARTICLE, code: "ART7" });
        await waitFor(() => expect(onChange).toHaveBeenCalledWith("ART7MyLabel"));
        expect(onChange).not.toHaveBeenCalledWith("myLabel");
    });

    it("never writes the pill picker's placeholder into the name", async () => {
        const onChange = vi.fn();
        renderName("{{context(contentValues:/missing;defaultValue:Could not resolve contentValues:/missing )}}", "", onChange);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(onChange).not.toHaveBeenCalled();
    });

    it("cleans the resolved prefix like typed input", async () => {
        const onChange = vi.fn();
        renderName("{{context(contentValues:/code;defaultValue:)}}", "", onChange, { _hid: "", code: "AB-12 x" } as unknown as IValues);
        await waitFor(() => expect(onChange).toHaveBeenCalledWith("AB12xMyLabel"));
    });
});
