import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import type { IField, ISchema, IValues } from "herp-types";
import { FormValidationModes, fieldTypeOf, toHid } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import Form from "../../../forms/Form";
import { DataContextProvider } from "../../../../app/dataContext/DataContext";

/**
 * @file Spec of the requests of the default reference widget for a stored value. The stored record
 * loads by its id and shows its label, and the option list does not load before the picker opens.
 * This holds for a field of one field type (`Field__dateOnly.<hex>`), which loads through the
 * fields endpoint, and stays the same for a content record and a config record.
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
