import type { IFieldFilter, IFieldsInputWidgetProps, IFieldWidget, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "jotai";
import FieldFilterChips from "./FieldFilterChips";

/**
 * @file The filter widget sits in a form like the other composite inputs: in an outlined fieldset
 * with the field's label and description, the label hidden only when the widget says so. A chip
 * of a nested path (a part of a dateRange or a measure) can be removed like any other chip.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock("../../../../app/modal/Modal", () => ({ Modal: () => null }));
vi.mock("../../../../utils/useConfiguration", () => ({ default: () => ({ data: undefined }) }));
vi.mock("../../../../app/dataContext/useDataContextResolver", () => ({ default: () => ({ resolved: undefined }) }));
vi.mock("../../../../app/dataContext/DataContext", () => ({ useDataContextSchemaById: () => undefined }));

const field = {
    _hid: "Field__filter.6af425fa65da0f2a50acada0", type: "field", fieldType: "filter", bundle: "", name: "filter",
    label: "Fixed Filter", description: "Restricts the endpoint", optional: true, filterSchema: "Content__shop__order",
} as unknown as IFieldFilter;

function renderChips(widget?: IFieldWidget<IValues>, value: string | null = null, onChange: (value: string | null) => void = () => undefined) {
    const props = { value, field, path: ["filter"], onChange, widget } as unknown as IFieldsInputWidgetProps<string | null, IFieldFilter, IFieldWidget<IValues>>;
    render(<QueryClientProvider client={new QueryClient()}><Provider><FieldFilterChips {...(props as Parameters<typeof FieldFilterChips>[0])} /></Provider></QueryClientProvider>);
}

afterEach(() => cleanup());

describe("FieldFilterChips", () => {
    it("shows the field's label and description around its chips", () => {
        renderChips();
        expect(screen.getByText("Fixed Filter")).toBeTruthy();
        expect(screen.getByText("Restricts the endpoint")).toBeTruthy();
        expect(screen.getByText("No filters")).toBeTruthy();
    });

    it("hides the label when the widget asks for it", () => {
        renderChips({ configuration: { hideLabel: true } } as unknown as IFieldWidget<IValues>);
        expect(screen.queryByText("Fixed Filter")).toBeNull();
    });

    it("removes the chip of a nested part path", () => {
        const fields = { "range.start": { $gte: "2026-01-01T00:00" }, title: { $eq: "a" } };
        const changes: Array<string | null> = [];
        renderChips(undefined, JSON.stringify({ _hid: "", fields }), value => changes.push(value));
        const chipLabel = screen.getByText("range.start $gte 2026-01-01T00:00");
        const deleteIcon = chipLabel.parentElement?.querySelector("svg");
        if (!deleteIcon) throw new Error("expected a delete icon on the chip");
        fireEvent.click(deleteIcon);
        expect(changes).toHaveLength(1);
        expect(JSON.parse(changes[0] ?? "null")).toEqual({ _hid: "", fields: { title: { $eq: "a" } } });
    });
});
