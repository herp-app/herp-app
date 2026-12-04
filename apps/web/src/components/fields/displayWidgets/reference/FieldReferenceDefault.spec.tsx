import type { AxiosAdapter } from "axios";
import type { IFieldReference, IFieldsDisplayDefaultConfiguration, IFieldWidget, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Axios from "axios";
import { Provider, createStore } from "jotai";
import { DataContextProvider } from "../../../../app/dataContext/DataContext";
import { queryClient as appQueryClient } from "../../../../utils/queryClient";
import FieldReferenceDefault from "./FieldReferenceDefault";

/**
 * @file Unit tests of the config references of the default reference display widget: the label comes
 * from the document below its type's `restPath`, and a type no endpoint serves by hid asks nothing
 * and shows the empty field instead of loading for good. A content reference shows the record's own
 * label (`_label`), or the widget's label override with the references its pills walk.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const HEX = "6ae8ca8b50f9ed18c0c10e0b";

const fieldOf = (referenceType: string) => ({
    _hid: "Field.6ae8ca8bd7e12e05f534be0d",
    type: "field",
    fieldType: "reference",
    name: "target",
    label: "Target",
    reference: { type: referenceType },
}) as unknown as IFieldReference;
const display = {} as IFieldsDisplayDefaultConfiguration;

describe("FieldReferenceDefault display widget: config references", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requested: string[];
    let client: QueryClient;

    beforeEach(() => {
        requested = [];
        const adapter: AxiosAdapter = async (config) => {
            requested.push(String(config.url).replace(/^.*?\/api(?=\/)/, ""));
            return { data: { _hid: `FieldWidget.${HEX}`, label: "Compact" }, status: 200, statusText: "OK", headers: {}, config };
        };
        Axios.defaults.adapter = adapter;
        client = new QueryClient({
            defaultOptions: { queries: { queryFn: appQueryClient.getDefaultOptions().queries?.queryFn } },
        });
    });

    afterEach(async () => {
        cleanup();
        await client.cancelQueries();
        client.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function renderWidget(referenceType: string, value: string) {
        return render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root">
                        <FieldReferenceDefault value={value} field={fieldOf(referenceType)} display={display} />
                    </DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
    }

    it("labels a reference from the document below the type's restPath", async () => {
        renderWidget("FieldWidget", `FieldWidget.${HEX}`);
        await waitFor(() => expect(screen.getByText("Compact")).toBeDefined());
        expect(requested).toEqual([`/fieldWidgets/FieldWidget.${HEX}`]);
    });

    it("asks nothing for a type no endpoint serves by hid and shows the empty field", async () => {
        const { container } = renderWidget("Counter", `Counter.${HEX}`);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(requested).toEqual([]);
        expect(container.querySelector(".MuiSkeleton-root")).toBeNull();
    });
});

const PERSON_HID = "Content__crm__persons.6ae8ca8b50f9ed18c0c10e0c";
const COMPANY = { _hid: "Content__crm__companies.6ae8ca8b50f9ed18c0c10e0d", name: "ACME" };

describe("FieldReferenceDefault display widget: label of a record", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requested: string[];
    let client: QueryClient;

    beforeEach(() => {
        requested = [];
        const adapter: AxiosAdapter = async (config) => {
            const url = decodeURIComponent(String(config.url)).replace(/^.*?\/api(?=\/)/, "");
            requested.push(url);
            const populated = url.includes("populate=company");
            const person = { _hid: PERSON_HID, _label: "Label of the api", name: "Ada", company: populated ? COMPANY : COMPANY._hid };
            return { data: person, status: 200, statusText: "OK", headers: {}, config };
        };
        Axios.defaults.adapter = adapter;
        client = new QueryClient({
            defaultOptions: { queries: { queryFn: appQueryClient.getDefaultOptions().queries?.queryFn } },
        });
    });

    afterEach(async () => {
        cleanup();
        await client.cancelQueries();
        client.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function renderWidget(template?: string) {
        const widget = { configuration: template ? { labelTemplate: template } : {} } as unknown as IFieldWidget<IValues>;
        return render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root">
                        <FieldReferenceDefault value={PERSON_HID} field={fieldOf("Content__crm__persons")} display={display} widget={widget} />
                    </DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
    }

    it("shows the label the api resolved without a label override", async () => {
        renderWidget();
        await waitFor(() => expect(screen.getByText("Label of the api")).toBeDefined());
        // The entity is not read: the record brings its label.
        expect(requested).toEqual([`/content/crm/persons/${PERSON_HID}`]);
    });

    it("shows the label override with the references its pills walk", async () => {
        renderWidget("{{context(referencedContent:/name)}} at {{context(referencedContent:/company.name)}}");
        await waitFor(() => expect(screen.getByText("Ada at ACME")).toBeDefined());
        expect(requested).toEqual([`/content/crm/persons/${PERSON_HID}?populate=company`]);
    });
});
