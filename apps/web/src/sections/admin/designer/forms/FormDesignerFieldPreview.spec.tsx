import { describe, it, expect, vi } from "vitest";
import { screen, fireEvent } from "@testing-library/react";
import React, { useEffect } from "react";
import FormDesignerFieldPreview from "./FormDesignerFieldPreview";
import { renderWithFormDesigner } from "./test-utils";
import { useFormDesignerDispatch, useFormDesignerState } from "./FormDesignerContext";
import type { FormDesignerActions, IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import type { IField } from "herp-types";

// Mock the field input widgets to avoid loading the real components
vi.mock("../../../../components/fields/inputWidgets", () => ({
    default: {
        FieldDefaultDefault: ({ field }: any) => <div data-testid="widget">{field.label}</div>,
    },
    getInputWidgetById: () => null,
}));

// Mock sub-designer widgets
vi.mock("./fieldDesignerWidgets/FieldDocumentDesignerWidget", () => ({
    default: () => <div data-testid="document-widget">Document</div>,
}));
vi.mock("./fieldDesignerWidgets/FieldBlockDesignerWidget", () => ({
    default: () => <div data-testid="block-widget">Block</div>,
}));

function DispatchHelper({ action }: { action: FormDesignerActions }) {
    const dispatch = useFormDesignerDispatch();
    useEffect(() => { dispatch(action); }, []);
    return null;
}

function StateObserver({ onState }: { onState: (state: any) => void }) {
    const state = useFormDesignerState();
    useEffect(() => { onState(state); });
    return null;
}

function createTestElement(id: string, fieldType: string = "string"): IFormDesignerFieldConfiguration {
    return {
        id,
        region: "region1",
        layoutHid: "Layout.1",
        parent: "Entity.1",
        configuration: {
            _hid: `Field.${id}`,
            name: id,
            label: `Label ${id}`,
            fieldType,
            type: "field",
            bundle: "Bundle.1",
        } as IField,
    };
}

describe("FormDesignerFieldPreview", () => {

    it("should render delete button in fields mode", () => {
        const element = createTestElement("field1");

        renderWithFormDesigner(
            <FormDesignerFieldPreview element={element} />,
            { elements: [element] }
        );

        // Only delete button (no edit button anymore)
        const buttons = screen.getAllByRole("button");
        expect(buttons).toHaveLength(1);
    });

    it("should hide delete button in layout mode", () => {
        const element = createTestElement("field1");

        renderWithFormDesigner(
            <>
                <DispatchHelper action={{ type: "SET_DESIGNER_MODE", mode: "layout" }} />
                <FormDesignerFieldPreview element={element} />
            </>,
            { elements: [element] }
        );

        const buttons = screen.queryAllByRole("button");
        expect(buttons).toHaveLength(0);
    });

    it("should select field for editing when clicked in fields mode", () => {
        const element = createTestElement("field1");
        let lastState: any;

        renderWithFormDesigner(
            <>
                <FormDesignerFieldPreview element={element} />
                <StateObserver onState={(s) => { lastState = s; }} />
            </>,
            { elements: [element] }
        );

        expect(lastState.editFieldById).toBeUndefined();

        // Click the field preview itself
        fireEvent.click(screen.getByText("Label field1"));

        expect(lastState.editFieldById).toBe("field1");
    });

    it("should not select field for editing when clicked in layout mode", () => {
        const element = createTestElement("field1");
        let lastState: any;

        renderWithFormDesigner(
            <>
                <DispatchHelper action={{ type: "SET_DESIGNER_MODE", mode: "layout" }} />
                <FormDesignerFieldPreview element={element} />
                <StateObserver onState={(s) => { lastState = s; }} />
            </>,
            { elements: [element] }
        );

        fireEvent.click(screen.getByText("Label field1"));

        expect(lastState.editFieldById).toBeUndefined();
    });

    it("should render the widget for a string field", () => {
        const element = createTestElement("field1", "string");

        renderWithFormDesigner(
            <FormDesignerFieldPreview element={element} />,
            { elements: [element] }
        );

        expect(screen.getByTestId("widget")).toBeDefined();
        expect(screen.getByText("Label field1")).toBeDefined();
    });
});
