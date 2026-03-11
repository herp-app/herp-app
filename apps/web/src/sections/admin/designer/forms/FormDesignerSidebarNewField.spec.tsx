import { describe, it, expect } from "vitest";
import { screen } from "@testing-library/react";
import React from "react";
import FormDesignerSidebarNewField from "./FormDesignerSidbarNewField";
import { renderWithFormDesigner } from "./test-utils";
import type { IFieldTypeInformation } from "herp-types";

function createFieldTypeInfo(fieldType: string, label: string, description: string): IFieldTypeInformation {
    return {
        fieldType,
        label,
        description,
        schema: {} as any,
    };
}

describe("FormDesignerSidebarNewField", () => {

    it("should render all field types from the state", () => {
        const fieldTypes = [
            createFieldTypeInfo("string", "Text", "A single-line text field"),
            createFieldTypeInfo("number", "Number", "A numeric field"),
        ];

        renderWithFormDesigner(
            <FormDesignerSidebarNewField />,
            { fieldTypes }
        );

        expect(screen.getByText("Text")).toBeDefined();
        expect(screen.getByText("Number")).toBeDefined();
    });

    it("should show label and description for each field type", () => {
        const fieldTypes = [
            createFieldTypeInfo("boolean", "Boolean", "A true/false toggle field"),
        ];

        renderWithFormDesigner(
            <FormDesignerSidebarNewField />,
            { fieldTypes }
        );

        expect(screen.getByText("Boolean")).toBeDefined();
        expect(screen.getByText("A true/false toggle field")).toBeDefined();
    });

    it("should render nothing when fieldTypes is empty", () => {
        const { container } = renderWithFormDesigner(
            <FormDesignerSidebarNewField />,
            { fieldTypes: [] }
        );

        // No cards rendered
        expect(container.querySelectorAll(".MuiCard-root")).toHaveLength(0);
    });
});
