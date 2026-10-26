import type { IField } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, waitFor } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import FieldPreview from "./FieldPreview";

/**
 * @file Spec of the designer's input-mode field preview: without an initial value the field
 * starts as not there (undefined), so its default shows as in a new record; a value given is
 * shown as is, and an explicit null stays empty — the form never fills a default over a null.
 */

const STATUS: IField = {
    _hid: "Field__string.6ad000000000000000000041",
    type: "field",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name: "status",
    label: "Status",
    fieldType: "string",
    optional: true,
    defaultValue: "draft",
};

afterEach(() => {
    queryClient.clear();
});

function renderPreview(initialValue?: unknown) {
    render(
        <QueryClientProvider client={queryClient}>
            <FieldPreview field={STATUS} mode="input" initialValue={initialValue} />
        </QueryClientProvider>,
    );
}

const statusInput = (): HTMLInputElement => screen.getByLabelText("Status") as HTMLInputElement;

describe("FieldPreview in input mode", () => {
    it("shows the field's default when no initial value is given", async () => {
        renderPreview();
        await waitFor(() => expect(statusInput().value).toBe("draft"));
    });

    it("shows a given initial value instead of the default", async () => {
        renderPreview("published");
        await waitFor(() => expect(statusInput().value).toBe("published"));
    });

    it("keeps an explicit null empty", async () => {
        renderPreview(null);
        await screen.findByLabelText("Status");
        expect(statusInput().value).toBe("");
    });
});
