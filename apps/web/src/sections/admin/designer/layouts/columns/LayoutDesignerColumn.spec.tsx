import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import React from "react";
import LayoutDesignerColumn from "./LayoutDesignerColumn";
import { renderWithLayoutDesigner } from "../test-utils";
import type { ILayout } from "herp-types";
import { getNewColumn, getNewRow, getNewLayout } from "../LayoutDataGenerator";

// Mock sub-components to simplify rendering
vi.mock("../LayoutDesignerRegion", () => ({
    default: ({ name }: { name: string }) => <div data-testid="region">{name}</div>,
}));
vi.mock("../LayoutDesignerRows", () => ({
    default: () => <div data-testid="rows">Rows</div>,
}));
vi.mock("./LayoutDesignerColumnSettings", () => ({
    default: () => null,
}));
vi.mock("../LayoutDesignerFieldset", () => ({
    default: () => null,
}));

function createTestLayout(): ILayout {
    return getNewLayout({ bundle: "B.1", name: "test", label: "Test" });
}

describe("LayoutDesignerColumn", () => {

    it("should render the region for a column with a region", () => {
        const layout = createTestLayout();

        renderWithLayoutDesigner(
            <LayoutDesignerColumn
                path={["rows", "0"]}
                index={0}
                columnsLength={1}
            />,
            { layout }
        );

        expect(screen.getByTestId("region")).toBeDefined();
    });

    it("should hide control buttons when hideLayoutControls is true", () => {
        const layout = createTestLayout();

        renderWithLayoutDesigner(
            <LayoutDesignerColumn
                path={["rows", "0"]}
                index={0}
                columnsLength={1}
            />,
            { layout, hideLayoutControls: true }
        );

        // No add/resize/edit/delete buttons
        const buttons = screen.queryAllByRole("button");
        expect(buttons).toHaveLength(0);
    });

    it("should show control buttons when hideLayoutControls is false", () => {
        const col1 = getNewColumn(6, "region1");
        const col2 = getNewColumn(6, "region2");
        const layout: ILayout = {
            _hid: "Layout.1",
            type: "layout",
            bundle: "B.1",
            name: "test",
            label: "Test",
            rows: [{ _hid: "Row.1", columns: [col1, col2] }],
        };

        renderWithLayoutDesigner(
            <LayoutDesignerColumn
                path={["rows", "0"]}
                index={0}
                columnsLength={2}
            />,
            { layout, hideLayoutControls: false }
        );

        // Should have buttons: add before, add after, resize right, edit, delete
        const buttons = screen.queryAllByRole("button");
        expect(buttons.length).toBeGreaterThan(0);
    });

    it("should respect disableDelete prop", () => {
        const layout = createTestLayout();

        const { container } = renderWithLayoutDesigner(
            <LayoutDesignerColumn
                path={["rows", "0"]}
                index={0}
                columnsLength={1}
                disableDelete={true}
                disableEdit={true}
                disableAddControls={true}
                disableSizeControls={true}
            />,
            { layout, hideLayoutControls: false }
        );

        // All controls disabled via props
        const buttons = screen.queryAllByRole("button");
        expect(buttons).toHaveLength(0);
    });
});
