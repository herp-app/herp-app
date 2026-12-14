import type { IField, ISchema } from "herp-types";
import type { FormActionRef } from "./FormAction";
import { fieldTypeOf, toHid } from "herp-types";
import { createRef } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "../../../test/util/test-utils";
import { queryClient } from "../../utils/queryClient";
import Form from "./Form";

/**
 * @file Spec of the built-in Save button of a <Form>: a form with a submit and no `actionRef` shows
 * it (a settings card saves through it); a caller that takes the action through `actionRef` saves
 * by itself, so the form shows none; `showSaveButton={false}` hides it too. The form's own handle on
 * its action (for the tab's "Save changes?" question) does not count as a caller's ref.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const NAME: IField = { _hid: toHid(fieldTypeOf("string"), "6b1a00000000000000000001"), type: "field", bundle: BUNDLE, name: "name", label: "name", fieldType: "string", optional: true };
const SCHEMA: ISchema = { name: NAME };

afterEach(() => {
    queryClient.clear();
});

function renderForm(props: { actionRef?: React.Ref<FormActionRef>; showSaveButton?: boolean }) {
    render(
        <QueryClientProvider client={queryClient}>
            <Form hid="saveButtonForm" name="saveButtonForm" schema={SCHEMA} values={{ _hid: "", name: "a" }} onSubmit={async () => undefined} publishContext={false} {...props} />
        </QueryClientProvider>,
    );
}

describe("Form: built-in Save button", () => {
    it("shows the Save button when no caller takes the action", async () => {
        renderForm({});
        expect(await screen.findByRole("button", { name: "Save" })).toBeTruthy();
    });

    it("shows no Save button when the caller takes the action through actionRef", async () => {
        const ref = createRef<FormActionRef>();
        renderForm({ actionRef: ref });
        await waitFor(() => expect(ref.current).toBeTruthy());
        expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    });

    it("shows no Save button with showSaveButton false", async () => {
        renderForm({ showSaveButton: false });
        await screen.findByDisplayValue("a");
        expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    });
});
