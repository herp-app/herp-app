import { describe, it, expect, vi } from "vitest";
import { screen, act } from "@testing-library/react";
import React, { useEffect } from "react";
import FormDesignerSidebar from "./FormDesignerSidebar";
import { renderWithFormDesigner } from "./test-utils";
import { useFormDesignerDispatch } from "./FormDesignerContext";
import type { FormDesignerActions, IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import type { IField, ISchema } from "herp-types";

// Mock Translation component to render text directly
vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

// Mock Form component used by FormDesignerSidebarFieldEdit
vi.mock("../../../../components/forms/Form", () => ({
    default: ({ values }: any) => <div data-testid="form">Form for {values.label}</div>,
}));

// Mock useConfiguration used by FormDesignerSidebarExistingField for bundle fields
vi.mock("../../../../utils/useConfiguration", () => ({
    default: () => ({ data: undefined, isLoading: false }),
}));

// Helper component that dispatches an action inside the provider
function DispatchHelper({ action }: { action: FormDesignerActions }) {
    const dispatch = useFormDesignerDispatch();
    useEffect(() => { dispatch(action); }, []);
    return null;
}

function createTestElement(id: string): IFormDesignerFieldConfiguration {
    return {
        id,
        region: "region1",
        layoutHid: "Layout.1",
        parent: "Entity.1",
        configuration: {
            _hid: `Field.${id}`,
            name: id,
            label: `Label ${id}`,
            fieldType: "string",
            type: "field",
            bundle: "Bundle.1",
        } as IField,
    };
}

describe("FormDesignerSidebar", () => {

    it("should render tabs in fields mode", () => {
        renderWithFormDesigner(<FormDesignerSidebar />);

        expect(screen.getByText("Existing Fields")).toBeDefined();
        expect(screen.getByText("New Fields")).toBeDefined();
    });

    it("should render nothing in layout mode", () => {
        const { container } = renderWithFormDesigner(
            <>
                <DispatchHelper action={{ type: "SET_DESIGNER_MODE", mode: "layout" }} />
                <FormDesignerSidebar />
            </>
        );

        // In layout mode, sidebar returns null, so no tabs
        expect(screen.queryByText("Existing Fields")).toBeNull();
        expect(screen.queryByText("New Fields")).toBeNull();
    });

    it("should show field edit view when editFieldById is set", () => {
        const element = createTestElement("field1");

        const { container } = renderWithFormDesigner(
            <>
                <DispatchHelper action={{ type: "EDIT_FIELD", id: "field1" }} />
                <FormDesignerSidebar />
            </>,
            {
                elements: [element],
                fieldTypes: [{
                    fieldType: "string",
                    label: "Text",
                    description: "A text field",
                    schema: { _hid: "Schema.string", fields: {} } as unknown as ISchema,
                }],
            }
        );

        // Should show the field type label instead of tabs
        expect(screen.queryByText("Existing Fields")).toBeNull();
        expect(screen.getByText("Text")).toBeDefined();
    });
});
