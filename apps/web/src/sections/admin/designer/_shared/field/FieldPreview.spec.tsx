import type { IField } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, waitFor } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import { FieldPresentationProvider } from "../../../../../components/fields/fieldPresentation";
import FieldPreview from "./FieldPreview";

/**
 * @file Spec of the designer's input-mode field preview: without an initial value the field
 * starts as not there (undefined), so its default shows as in a new record; a value given is
 * shown as is, and an explicit null stays empty — the form never fills a default over a null.
 * In both modes the preview follows the label placement the enclosing designer proposes.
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

/** The preview inside a designer canvas whose placement proposes a left label. */
function renderProposedLeft(mode: "input" | "display") {
    return render(
        <QueryClientProvider client={queryClient}>
            <FieldPresentationProvider labelPlacement="left">
                <FieldPreview field={STATUS} mode={mode} initialValue="published" />
            </FieldPresentationProvider>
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

describe("FieldPreview label placement", () => {
    it("draws the input in a left label row when the designer proposes left", async () => {
        renderProposedLeft("input");
        const input = await screen.findByLabelText(/^Status/);
        expect(input.closest("[data-field-label-row]")).toBeTruthy();
    });

    it("draws the display value in a left label row when the designer proposes left", async () => {
        const { container } = renderProposedLeft("display");
        await screen.findByText("published");
        expect(container.querySelector("[data-field-label-row]")).toBeTruthy();
    });

    it("keeps the label on top without a proposal", async () => {
        const { container } = render(
            <QueryClientProvider client={queryClient}>
                <FieldPreview field={STATUS} mode="display" initialValue="published" />
            </QueryClientProvider>,
        );
        await screen.findByText("published");
        expect(container.querySelector("[data-field-label-row]")).toBeNull();
    });
});
