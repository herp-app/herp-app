import { describe, it, expect, vi } from "vitest";
import { screen, fireEvent } from "@testing-library/react";
import React, { useEffect } from "react";
import FormDesignerSidebarFieldEdit from "./FormDesignerSidebarFieldEdit";
import { renderWithFormDesigner } from "./test-utils";
import { useFormDesignerDispatch, useFormDesignerState } from "./FormDesignerContext";
import type { FormDesignerActions, IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import type { IField, ISchema } from "herp-types";

// Mock Form component
vi.mock("../../../../components/forms/Form", () => ({
    default: ({ values }: any) => <div data-testid="form">Form for {values.label}</div>,
}));

function DispatchHelper({ action }: { action: FormDesignerActions }) {
    const dispatch = useFormDesignerDispatch();
    useEffect(() => { dispatch(action); }, []);
    return null;
}

// Helper to observe state changes
function StateObserver({ onState }: { onState: (state: any) => void }) {
    const state = useFormDesignerState();
    useEffect(() => { onState(state); });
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

const testSchema: ISchema = {
    _hid: "Schema.string",
    fields: {
        label: { _hid: "f1", name: "label", label: "Label", fieldType: "string", type: "field", bundle: "B.1" },
    },
} as unknown as ISchema;


describe("FormDesignerSidebarFieldEdit", () => {

    it("should show field label and close button", () => {
        const element = createTestElement("field1");

        renderWithFormDesigner(
            <>
                <DispatchHelper action={{ type: "EDIT_FIELD", id: "field1" }} />
                <FormDesignerSidebarFieldEdit />
            </>,
            {
                elements: [element],
                fieldTypes: [{ fieldType: "string", label: "Text", description: "A text field", schema: testSchema }],
            }
        );

        expect(screen.getByText("Label field1")).toBeDefined();
        // Close button exists
        const closeButton = screen.getByRole("button");
        expect(closeButton).toBeDefined();
    });

    it("should dispatch CLOSE_EDIT_FIELD when close button is clicked", () => {
        const element = createTestElement("field1");
        let lastState: any;

        renderWithFormDesigner(
            <>
                <DispatchHelper action={{ type: "EDIT_FIELD", id: "field1" }} />
                <FormDesignerSidebarFieldEdit />
                <StateObserver onState={(s) => { lastState = s; }} />
            </>,
            {
                elements: [element],
                fieldTypes: [{ fieldType: "string", label: "Text", description: "A text field", schema: testSchema }],
            }
        );

        expect(lastState.editFieldById).toBe("field1");

        const closeButton = screen.getByRole("button");
        fireEvent.click(closeButton);

        expect(lastState.editFieldById).toBeUndefined();
    });

    it("should show error when field is not in elements list", () => {
        renderWithFormDesigner(
            <>
                <DispatchHelper action={{ type: "EDIT_FIELD", id: "nonexistent" }} />
                <FormDesignerSidebarFieldEdit />
            </>,
            {
                elements: [],
                fieldTypes: [],
            }
        );

        expect(screen.getByText(/nonexistent/)).toBeDefined();
    });

    it("should show error when no schema is found for field type", () => {
        const element = createTestElement("field1");

        renderWithFormDesigner(
            <>
                <DispatchHelper action={{ type: "EDIT_FIELD", id: "field1" }} />
                <FormDesignerSidebarFieldEdit />
            </>,
            {
                elements: [element],
                fieldTypes: [], // no schema for "string"
            }
        );

        expect(screen.getByText(/field1/)).toBeDefined();
    });
});
