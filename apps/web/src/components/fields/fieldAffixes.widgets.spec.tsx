// @vitest-environment jsdom
import type { IFieldNumber, IFieldsInputWidgetProps, IFieldString, IFieldWidget, ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useEffect } from "react";
import { DataContextProvider, useDataContextSet } from "../../app/dataContext/DataContext";
import FieldNumberDefaultInput from "./inputWidgets/number/FieldNumberDefault";
import FieldNumberDefaultDisplay from "./displayWidgets/number/FieldNumberDefault";
import FieldStringDefaultDisplay from "./displayWidgets/string/FieldStringDefault";

/**
 * @file Spec that input and display widgets show a prefix or suffix with a context pill as its
 * resolved text: the same pill of the record shows the live form values in a form (contentValues
 * served from formValues) and the record in a display.
 */

vi.mock("../translation/Translation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../translation/Translation")>()),
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const UNIT_PILL = "{{context(contentValues:/unit;defaultValue:-)}}";
const SCHEMA = { unit: { _hid: "Field__string.6b0530446ace1f78f83d8620", type: "field", name: "unit", label: "Unit", fieldType: "string" } } as unknown as ISchema;

const numberField = {
    _hid: "Field__number.6b0530446ace1f78f83d8621", type: "field", fieldType: "number",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "amount", label: "Amount", optional: true,
    options: { prefix: "approx.", suffix: UNIT_PILL },
} as unknown as IFieldNumber;

const stringField = {
    _hid: "Field__string.6b0530446ace1f78f83d8622", type: "field", fieldType: "string",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "note", label: "Note", optional: true,
    options: { prefix: "{{context(contentValues:/unit;defaultValue:-)}}: " },
} as unknown as IFieldString;

/** Publishes one key into the scope it sits in. */
function Publish({ contextKey, values }: { contextKey: string; values: IValues }) {
    const [setContext] = useDataContextSet(contextKey);
    useEffect(() => {
        setContext(values, SCHEMA);
    }, [setContext, values]);
    return null;
}

/** A scope that publishes `values` under `contextKey`, as a form or a display does. */
function Scope({ contextKey, children }: { contextKey: string; children: ReactNode }) {
    return <Provider store={createStore()}>
        <DataContextProvider contextName="scope" parent>
            <Publish contextKey={contextKey} values={VALUES} />
            {children}
        </DataContextProvider>
    </Provider>;
}

const VALUES = { _hid: "", unit: "kg" } as unknown as IValues;

afterEach(() => cleanup());

describe("prefix and suffix with context pills", () => {
    it("shows the resolved suffix in the number input of a form", async () => {
        const props = {
            value: 12, field: numberField, path: ["amount"], onChange: () => undefined, onFocus: () => undefined, onBlur: () => undefined,
            error: undefined, errorShow: false, focusingUsers: [], editedUsers: [],
        } as unknown as IFieldsInputWidgetProps<number, IFieldNumber, IFieldWidget<IValues>>;
        const { container } = render(<Scope contextKey="formValues"><FieldNumberDefaultInput {...props} /></Scope>);
        await waitFor(() => expect(container.textContent).toContain("kg"));
        expect(container.textContent).toContain("approx.");
        expect(container.textContent).not.toContain("{{");
    });

    it("shows the resolved suffix in the number display of a record", async () => {
        const { container } = render(<Scope contextKey="contentValues">
            <FieldNumberDefaultDisplay value="12" field={numberField} display={{ _hid: "" }} />
        </Scope>);
        await waitFor(() => expect(container.textContent).toContain("approx.12kg"));
    });

    it("shows the resolved prefix in the string display", async () => {
        const { container } = render(<Scope contextKey="contentValues">
            <FieldStringDefaultDisplay value="fresh" field={stringField} display={{ _hid: "" }} />
        </Scope>);
        await waitFor(() => expect(container.textContent).toContain("kg: "));
        expect(container.textContent).not.toContain("{{");
    });
});
