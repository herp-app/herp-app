import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import type { IField, ISchema, IValues } from "herp-types";
import { FormValidationModes, fieldTypeOf, toHid } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { Query } from "mingo";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "../../../test/util/test-utils";
import { queryClient } from "../../utils/queryClient";
import Form from "../../components/forms/Form";
import { DataContextProvider } from "./DataContext";

/**
 * @file Spec of the whole reference hop chain (stage C, E23 D2/D3): a form publishes its values as
 * formValues, a reference field to the date fields filters with
 * `_hid $in {{context(formValues:/entity/fields;…;hids)}}`, the resolver follows the entity hid,
 * the loader fetches that entity once, and the picker then offers only the date fields of the
 * entity the form names.
 */

vi.mock("../../components/translation/Translation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../components/translation/Translation")>()),
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.6b05304453f60e44c3b5be54";
const ENTITY = "Entity.6b0530446ace1f78f83d85f6";
const OTHER_ENTITY = "Entity.6b0530458ac2fd22889caff9";
const DUE = { _hid: "Field__dateOnly.6b053044e1b73022b9103c58", type: "field", name: "due", label: "Due", fieldType: "dateOnly" };
const START = { _hid: "Field__date.6b053044d42d0b407e89f7d8", type: "field", name: "start", label: "Start", fieldType: "date" };
const TITLE = { _hid: "Field__string.6b053045105883d1cfbcfbf1", type: "field", name: "title", label: "Title", fieldType: "string" };
/** A date field of another entity: it must never be offered. */
const OTHER_DUE = { _hid: "Field__dateOnly.6b0530446ace1f78f83d85f7", type: "field", name: "otherDue", label: "Other due", fieldType: "dateOnly" };
const ALL_FIELDS = [DUE, START, TITLE, OTHER_DUE];

const ENTITIES: Record<string, IValues> = {
    [ENTITY]: { _hid: ENTITY, type: "entity", name: "tasks", label: "Tasks", fields: { due: DUE, start: START, title: TITLE } } as unknown as IValues,
    [OTHER_ENTITY]: { _hid: OTHER_ENTITY, type: "entity", name: "notes", label: "Notes", fields: { otherDue: OTHER_DUE } } as unknown as IValues,
};

/** The filter a planner editor gives its date field reference (D3). */
const DATE_FIELD_FILTER = JSON.stringify({
    _hid: "",
    fields: {
        _hid: { $in: "{{context(formValues:/entity/fields;defaultValue:Could not resolve formValues:/entity/fields ;hids)}}" },
        fieldType: { $in: ["dateOnly", "date"] },
    },
});

const SCHEMA: ISchema = {
    entity: {
        _hid: toHid(fieldTypeOf("reference"), "6b0530446ace1f78f83d85f8"), type: "field", bundle: BUNDLE,
        name: "entity", label: "Entity", fieldType: "reference", optional: true, reference: { type: "Entity" },
    } as unknown as IField,
    dateField: {
        _hid: toHid(fieldTypeOf("reference"), "6b0530446ace1f78f83d85f9"), type: "field", bundle: BUNDLE,
        name: "dateField", label: "Date field", fieldType: "reference", optional: true,
        reference: { type: "Field__dateOnly", filter: DATE_FIELD_FILTER },
    } as unknown as IField,
};

interface FieldListRequest {
    filter: unknown;
}

describe("reference hop chain", () => {
    const originalAdapter = Axios.defaults.adapter;
    let fieldLists: FieldListRequest[];

    beforeEach(() => {
        fieldLists = [];
        const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
            const url = decodeURIComponent(String(config.url).replace(/^.*?(\/(entities|fields)\b)/, "$1"));
            const ok = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config });
            const byId = /^\/entities\/(Entity\.[0-9a-f]{24})$/.exec(url);
            if (byId && ENTITIES[byId[1]]) return ok(ENTITIES[byId[1]]);
            if (url.startsWith("/fields")) {
                const filterParam = /[?&]filter=(.*?)(&|$)/.exec(url)?.[1];
                const filter: { fields?: Record<string, unknown> } = filterParam ? JSON.parse(filterParam) : {};
                fieldLists.push({ filter });
                const matching = new Query(filter.fields ?? {}).find(ALL_FIELDS).all();
                return ok({ data: matching, length: matching.length });
            }
            if (url.startsWith("/entities")) return ok({ data: Object.values(ENTITIES), length: 2 });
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

    it("offers only the date fields of the entity in formValues", async () => {
        const values = { _hid: "TmpView.1", entity: ENTITY } as unknown as IValues;
        render(<QueryClientProvider client={queryClient}>
            <DataContextProvider contextName="root">
                <Form hid="plannerSettings" name="plannerSettings" schema={SCHEMA} values={values} contextKey="formValues" configuration={{ mode: FormValidationModes.edit }} />
            </DataContextProvider>
        </QueryClientProvider>);

        const labelled = await screen.findAllByLabelText("Date field");
        const input = labelled.find((element) => element.tagName === "INPUT") as HTMLInputElement;
        fireEvent.keyDown(input, { key: "ArrowDown" });
        const listbox = await screen.findByRole("listbox");
        await waitFor(() => expect(within(listbox).getByText("Due")).toBeDefined());
        expect(within(listbox).getByText("Start")).toBeDefined();
        expect(within(listbox).queryByText("Title")).toBeNull();
        expect(within(listbox).queryByText("Other due")).toBeNull();

        // Every field list went out with the resolved hids, never with the placeholder.
        expect(fieldLists.length).toBeGreaterThan(0);
        for (const request of fieldLists) {
            expect(request.filter).toEqual({
                _hid: "",
                fields: { _hid: { $in: [DUE._hid, START._hid, TITLE._hid] }, fieldType: { $in: ["dateOnly", "date"] } },
            });
        }
    });
});
