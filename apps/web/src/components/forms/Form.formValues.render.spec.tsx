import type { IField, ISchema, IValues } from "herp-types";
import { FormValidationModes, fieldTypeOf, toHid } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../test/util/test-utils";
import { queryClient } from "../../utils/queryClient";
import { DataContextProvider, useDataContextById } from "../../app/dataContext/DataContext";
import Form from "./Form";

/**
 * @file Spec that a form's live values stay in the `formValues` context when its host renders
 * again with the same record: the host (FormSection) passes a new but equal `values` object on every
 * render (a tab switch renders it again), and the form must not put its start values back over the
 * user's unsaved change, or a visibility rule on that change hides its element again.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const TITLE: IField = {
    _hid: toHid(fieldTypeOf("string"), "6afe9fd3284639ff10f01879"), type: "field", bundle: BUNDLE,
    name: "title", label: "title", fieldType: "string", optional: true,
};
const SCHEMA: ISchema = { title: TITLE };
const RECORD_HID = "Content__shop__variants.6afe9fd3284639ff10f0187a";

/** Shows what the context holds as `formValues`. */
function Published() {
    const values = useDataContextById<IValues>("formValues");
    return <span data-testid="published">{String(values?.title ?? "")}</span>;
}

/** The host: a new `values` object with the same record on every render, like FormSection. */
function Host({ render: renderCount }: { render: number }) {
    const values = { _hid: RECORD_HID, title: "Old" } as unknown as IValues;
    return <QueryClientProvider client={queryClient}>
        <DataContextProvider contextName="root">
            <span data-render={renderCount} />
            <Form hid="variantForm" name="variantForm" schema={SCHEMA} values={values} contextKey="formValues" configuration={{ mode: FormValidationModes.edit }} />
            <Published />
        </DataContextProvider>
    </QueryClientProvider>;
}

afterEach(() => {
    queryClient.clear();
});

describe("Form formValues", () => {
    it("keeps the unsaved change when its host renders again with the same record", async () => {
        const { rerender } = render(<Host render={1} />);
        await waitFor(() => expect(screen.getByTestId("published").textContent).toBe("Old"));

        fireEvent.change(await screen.findByLabelText("title"), { target: { value: "New" } });
        await waitFor(() => expect(screen.getByTestId("published").textContent).toBe("New"));

        rerender(<Host render={2} />);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(screen.getByTestId("published").textContent).toBe("New");
    });
});
