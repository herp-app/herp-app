import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import React from "react";
import LayoutDesignerRegionItem from "./LayoutDesignerRegionItem";
import { renderWithLayoutDesigner } from "./test-utils";
import type { ILayoutDesignerElements } from "./LayoutDesignerContext";

function createTestItem(id: string): ILayoutDesignerElements {
    return {
        id,
        region: "region1",
        component: <div data-testid={`child-${id}`}>Child {id}</div>,
    };
}

describe("LayoutDesignerRegionItem", () => {

    it("should render children", () => {
        const item = createTestItem("item1");

        renderWithLayoutDesigner(
            <LayoutDesignerRegionItem item={item}>
                <div data-testid="test-child">Test Content</div>
            </LayoutDesignerRegionItem>
        );

        expect(screen.getByTestId("test-child")).toBeDefined();
        expect(screen.getByText("Test Content")).toBeDefined();
    });

    it("should show drag indicator when drag is enabled", () => {
        const item = createTestItem("item1");

        renderWithLayoutDesigner(
            <LayoutDesignerRegionItem item={item}>
                <span>Content</span>
            </LayoutDesignerRegionItem>,
            { disableDrag: false }
        );

        // DragIndicatorIcon renders an SVG with testid from MUI
        expect(screen.getByTestId("DragIndicatorIcon")).toBeDefined();
    });

    it("should hide drag indicator when drag is disabled", () => {
        const item = createTestItem("item1");

        renderWithLayoutDesigner(
            <LayoutDesignerRegionItem item={item}>
                <span>Content</span>
            </LayoutDesignerRegionItem>,
            { disableDrag: true }
        );

        expect(screen.queryByTestId("DragIndicatorIcon")).toBeNull();
    });
});
