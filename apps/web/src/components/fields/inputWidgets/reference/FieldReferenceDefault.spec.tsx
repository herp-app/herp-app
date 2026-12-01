import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import type { IField, ISchema, IValues } from "herp-types";
import { FormValidationModes, fieldTypeOf, toHid } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import Form from "../../../forms/Form";
import { DataContextProvider } from "../../../../app/dataContext/DataContext";

/**
 * @file Spec of the requests of the default reference widget for a stored value. The stored record
 * loads by its id and shows its label, and the option list does not load before the picker opens.
 * This holds for a field of one field type (`Field__dateOnly.<hex>`), which loads through the
 * fields endpoint, and stays the same for a content record and a config record. A label override
 * (`labelTemplate`) of the widget names the stored record and the options, the record is loaded with
 * the references its pills walk, and the search looks at the direct fields its pills name.
 */

vi.mock("../../../translation/Translation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../translation/Translation")>()),
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.6b05304453f60e44c3b5be54";
const DUE = { _hid: "Field__dateOnly.6b053044e1b73022b9103c58", type: "field", name: "due", label: "Due", fieldType: "dateOnly" };
const CUSTOMER = { _hid: "Content__crm__customers.6b053044d42d0b407e89f7d8", name: "Ada" };
const DISPLAY = { _hid: "Display.6b053045105883d1cfbcfbf1", type: "display", name: "card", label: "Card" };

/** The records the fake api serves by id, keyed by their path below /api. */
const BY_ID: Record<string, IValues> = {
    [`/fields/${DUE._hid}`]: DUE as unknown as IValues,
    [`/content/crm/customers/${CUSTOMER._hid}`]: CUSTOMER as unknown as IValues,
    [`/displays/${DISPLAY._hid}`]: DISPLAY as unknown as IValues,
};

/** The list paths the fake api serves, all with one page of the record above. */
const LISTS: Record<string, IValues> = {
    "/fields": DUE as unknown as IValues,
    "/content/crm/customers": CUSTOMER as unknown as IValues,
    "/displays": DISPLAY as unknown as IValues,
};

/** A form with one reference field to `type`. */
function schemaFor(type: string): ISchema {
    return {
        target: {
            _hid: toHid(fieldTypeOf("reference"), "6b0530446ace1f78f83d85f9"), type: "field", bundle: BUNDLE,
            name: "target", label: "Target", fieldType: "reference", optional: true, reference: { type },
        } as unknown as IField,
    };
}

describe("<FieldReferenceDefault> stored value", () => {
    const originalAdapter = Axios.defaults.adapter;
    let byIdRequests: string[];
    let listRequests: string[];

    beforeEach(() => {
        byIdRequests = [];
        listRequests = [];
        const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
            const path = decodeURIComponent(String(config.url)).replace(/^.*?\/api(?=\/)/, "").split("?")[0];
            const ok = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config });
            if (BY_ID[path]) {
                byIdRequests.push(path);
                return ok(BY_ID[path]);
            }
            if (LISTS[path]) {
                listRequests.push(path);
                return ok({ data: [LISTS[path]], length: 1 });
            }
            throw new AxiosError("Not found", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                status: 404, statusText: "Not found", data: {}, headers: {}, config,
            });
        };
        Axios.defaults.adapter = adapter;
    });

    afterEach(async () => {
        cleanup();
        await queryClient.cancelQueries();
        queryClient.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function renderWith(type: string, stored: string) {
        const values = { _hid: "TmpView.1", target: stored } as unknown as IValues;
        render(<QueryClientProvider client={queryClient}>
            <DataContextProvider contextName="root">
                <Form hid="referenceSpec" name="referenceSpec" schema={schemaFor(type)} values={values} configuration={{ mode: FormValidationModes.edit }} />
            </DataContextProvider>
        </QueryClientProvider>);
    }

    async function shownLabel(): Promise<string> {
        const labelled = await screen.findAllByLabelText("Target");
        const input = labelled.find((element) => element.tagName === "INPUT") as HTMLInputElement;
        return input.value;
    }

    it.each([
        ["a field of one field type", "Field__dateOnly", DUE._hid, `/fields/${DUE._hid}`, "Due"],
        ["a content record", "Content__crm__customers", CUSTOMER._hid, `/content/crm/customers/${CUSTOMER._hid}`, "Ada"],
        ["a config record", "Display", DISPLAY._hid, `/displays/${DISPLAY._hid}`, "Card"],
    ])("shows %s by one by-id request and loads no list", async (_name, type, stored, byIdPath, label) => {
        renderWith(type, stored);
        await waitFor(async () => expect(await shownLabel()).toBe(label));
        // Give a late list request the time to go out.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(byIdRequests).toEqual([byIdPath]);
        expect(listRequests).toEqual([]);
    });
});

const PERSON = {
    _hid: "Content__crm__persons.6b053044d42d0b407e89f7d9",
    _label: "Label of the api",
    name: "Ada",
    city: "Berlin",
    company: "Content__crm__companies.6b053044d42d0b407e89f7da",
};
const COMPANY = { _hid: "Content__crm__companies.6b053044d42d0b407e89f7da", name: "ACME" };

/** The reference input widget with a label override. */
const INPUT_WIDGET_TYPE = "FieldWidgetType.627cb10a2f2a48156ea2b8ef";

describe("<FieldReferenceDefault> label override", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requests: string[];

    beforeEach(() => {
        requests = [];
        const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
            const url = decodeURIComponent(String(config.url)).replace(/^.*?\/api(?=\/)/, "");
            const [path, query = ""] = url.split("?");
            requests.push(url);
            const ok = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config });
            const populated = query.includes("populate=company") ? { ...PERSON, company: COMPANY } : PERSON;
            if (path === `/content/crm/persons/${PERSON._hid}`) return ok(populated);
            if (path === "/content/crm/persons") return ok({ data: [populated], length: 1 });
            if (path === "/entities/crm/persons") return ok({ _hid: "Entity.6b053045105883d1cfbcfbf3", name: "persons", defaultReferenceLabel: "{{context(referencedContent:/city)}}" });
            throw new AxiosError("Not found", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                status: 404, statusText: "Not found", data: {}, headers: {}, config,
            });
        };
        Axios.defaults.adapter = adapter;
    });

    afterEach(async () => {
        cleanup();
        await queryClient.cancelQueries();
        queryClient.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function renderWithTemplate(template: string, stored?: string) {
        const schema: ISchema = {
            target: {
                ...(schemaFor("Content__crm__persons").target as unknown as IValues),
                defaultInputWidget: {
                    _hid: "FieldWidget.6b053045105883d1cfbcfbf2",
                    type: "fieldWidget",
                    name: "personSelect",
                    label: "Person select",
                    widgetType: INPUT_WIDGET_TYPE,
                    configuration: { labelTemplate: template },
                },
            } as unknown as IField,
        };
        const values = { _hid: "TmpView.1", ...(stored ? { target: stored } : {}) } as unknown as IValues;
        render(<QueryClientProvider client={queryClient}>
            <DataContextProvider contextName="root">
                <Form hid="referenceSpec" name="referenceSpec" schema={schema} values={values} configuration={{ mode: FormValidationModes.edit }} />
            </DataContextProvider>
        </QueryClientProvider>);
    }

    async function input(): Promise<HTMLInputElement> {
        const labelled = await screen.findAllByLabelText("Target");
        return labelled.find((element) => element.tagName === "INPUT") as HTMLInputElement;
    }

    it("names the stored record by the label override instead of the label of the api", async () => {
        renderWithTemplate("{{context(referencedContent:/name)}} ({{context(referencedContent:/city)}})", PERSON._hid);
        await waitFor(async () => expect((await input()).value).toBe("Ada (Berlin)"));
    });

    it("loads the stored record with the references the pills walk", async () => {
        renderWithTemplate("{{context(referencedContent:/name)}} at {{context(referencedContent:/company.name)}}", PERSON._hid);
        await waitFor(async () => expect((await input()).value).toBe("Ada at ACME"));
        expect(requests).toContain(`/content/crm/persons/${PERSON._hid}?populate=company`);
    });

    it("searches the direct fields the pills of the label override name", async () => {
        renderWithTemplate("{{context(referencedContent:/name)}}, {{context(referencedContent:/city)}}, {{context(referencedContent:/company.name)}}");
        const field = await input();
        fireEvent.keyDown(field, { key: "ArrowDown" });
        fireEvent.change(field, { target: { value: "ber" } });
        await waitFor(() => expect(requests.some((url) => url.startsWith("/content/crm/persons?") && url.includes("filter="))).toBe(true), { timeout: 2000 });
        const searched = requests.find((url) => url.startsWith("/content/crm/persons?") && url.includes("filter=")) ?? "";
        const filter = JSON.parse(searched.split("filter=")[1].split("&")[0]) as { fields: unknown };
        expect(filter.fields).toEqual({ $or: [
            { name: { $regex: "ber", $options: "i" } },
            { city: { $regex: "ber", $options: "i" } },
        ] });
        // The options load with the references the pills walk.
        expect(searched).toContain("populate=company");
    });

    it("searches the fields of the entity's default reference label without an override", async () => {
        renderWithTemplate("");
        const field = await input();
        fireEvent.keyDown(field, { key: "ArrowDown" });
        fireEvent.change(field, { target: { value: "ber" } });
        const searchedByCity = (url: string) => url.startsWith("/content/crm/persons?") && url.includes("filter=") && url.includes("city");
        await waitFor(() => expect(requests.some(searchedByCity)).toBe(true), { timeout: 2000 });
        const searched = requests.find(searchedByCity) ?? "";
        const filter = JSON.parse(searched.split("filter=")[1].split("&")[0]) as { fields: unknown };
        expect(filter.fields).toEqual({ $or: [{ city: { $regex: "ber", $options: "i" } }] });
    });
});
