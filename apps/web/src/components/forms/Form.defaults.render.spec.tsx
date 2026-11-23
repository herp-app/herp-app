import type { IField, ISchema, IValues } from "herp-types";
import type { FormActionRef } from "./FormAction";
import { FormValidationModes, fieldTypeOf, toHid } from "herp-types";
import { createRef } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "../../../test/util/test-utils";
import { queryClient } from "../../utils/queryClient";
import Form from "./Form";

/**
 * @file Spec of the defaults a real <Form> opened on a raw schema (an ask-user task form, a
 * payload form) seeds and submits. An empty text ('') is never a default, whatever the field
 * type: an enumeration seeded with '' was submitted and refused ("must be one of …"), a date
 * with '' is no date, and a text that has to be filled is not filled by ''. A boolean whose
 * default is an unresolved `{{…}}` expression shows its checkbox off — the form seeds nothing from
 * it, so an "on" would show a value that is never sent.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function field(name: string, fieldType: string, hex: string, extra: Partial<IField> = {}): IField {
    return { _hid: toHid(fieldTypeOf(fieldType), hex), type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra };
}

afterEach(() => {
    queryClient.clear();
});

type Saved = { ok: boolean; submitted?: IValues };

/** The form, rendered on `schema` with `values` (none: create mode). */
function renderForm(schema: ISchema, values: IValues | undefined, mode: FormValidationModes): { save: () => Promise<Saved> } {
    const ref = createRef<FormActionRef>();
    let submitted: IValues | undefined;
    render(
        <QueryClientProvider client={queryClient}>
            <Form hid="defaultsForm" name="defaultsForm" schema={schema} values={values} actionRef={ref} onSubmit={async (sent) => { submitted = sent; }} configuration={{ mode }} publishContext={false} />
        </QueryClientProvider>,
    );
    const save = async (): Promise<Saved> => {
        await waitFor(() => expect(ref.current).toBeTruthy());
        const ok = await new Promise<boolean>((resolve) => {
            act(() => { ref.current?.saved((success) => resolve(success)); });
        });
        return { ok, submitted };
    };
    return { save };
}

describe("Form defaults: an empty text is no default", () => {
    it("seeds and submits nothing for an empty text default — enumeration, date and text alike", async () => {
        const schema: ISchema = {
            priority: field("priority", "enumeration", "6ad000000000000000000061", { defaultValue: "", items: { low: "Low", high: "High" } }),
            due: field("due", "date", "6ad000000000000000000062", { defaultValue: "" }),
            note: field("note", "string", "6ad000000000000000000063", { defaultValue: "" }),
            title: field("title", "string", "6ad000000000000000000064", { defaultValue: "Call back" }),
        };
        const form = renderForm(schema, undefined, FormValidationModes.create);

        await waitFor(async () => expect((await screen.findByLabelText("title") as HTMLInputElement).value).toBe("Call back"));
        expect((screen.getByLabelText("note") as HTMLInputElement).value).toBe("");

        const { ok, submitted } = await form.save();
        expect(ok).toBe(true);
        expect(submitted).toMatchObject({ title: "Call back" });
        expect(submitted).not.toHaveProperty("priority");
        expect(submitted).not.toHaveProperty("due");
        expect(submitted).not.toHaveProperty("note");
    });
});

describe("Form defaults: a boolean with an unresolved expression default", () => {
    const schema: ISchema = {
        notify: field("notify", "boolean", "6ad000000000000000000065", { defaultValue: "{{context(currentUser:/currentUser/isAdmin)}}" }),
        title: field("title", "string", "6ad000000000000000000066"),
    };

    it("shows unchecked and submits nothing for it while the record has no value", async () => {
        const form = renderForm(schema, { _hid: "Content__task.6ad000000000000000000067", title: "t" }, FormValidationModes.edit);

        // The herp-ui Switch, named by the field label.
        const control = await screen.findByRole("checkbox", { name: "notify" });
        expect(control.getAttribute("aria-checked")).toBe("false");

        const { ok, submitted } = await form.save();
        expect(ok).toBe(true);
        expect(submitted).not.toHaveProperty("notify");
    });

    it("submits true once it is checked", async () => {
        const form = renderForm(schema, { _hid: "Content__task.6ad000000000000000000067", title: "t" }, FormValidationModes.edit);

        fireEvent.click(await screen.findByRole("checkbox", { name: "notify" }));
        await waitFor(() => expect(screen.getByRole("checkbox", { name: "notify" }).getAttribute("aria-checked")).toBe("true"));

        const { ok, submitted } = await form.save();
        expect(ok).toBe(true);
        expect(submitted).toMatchObject({ notify: true });
    });
});
