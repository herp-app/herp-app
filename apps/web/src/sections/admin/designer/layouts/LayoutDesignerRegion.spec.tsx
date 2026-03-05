import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import React from "react";
import LayoutDesignerRegion from "./LayoutDesignerRegion";
import { renderWithLayoutDesigner } from "./test-utils";
import type { ILayoutDesignerElements } from "./LayoutDesignerContext";

describe("LayoutDesignerRegion", () => {

    it("should render the region name", () => {
        renderWithLayoutDesigner(
            <LayoutDesignerRegion name="testRegion" />
        );

        expect(screen.getByText("testRegion")).toBeDefined();
    });

    it("should render elements that match the region", () => {
        const elements: ILayoutDesignerElements[] = [
            { id: "elem1", region: "testRegion", component: <div data-testid="elem1">Element 1</div> },
            { id: "elem2", region: "otherRegion", component: <div data-testid="elem2">Element 2</div> },
        ];

        renderWithLayoutDesigner(
            <LayoutDesignerRegion name="testRegion" />,
            { elements }
        );

        expect(screen.getByText("Element 1")).toBeDefined();
        expect(screen.queryByText("Element 2")).toBeNull();
    });

    it("should render no elements when none match the region", () => {
        const elements: ILayoutDesignerElements[] = [
            { id: "elem1", region: "otherRegion", component: <div>Other</div> },
        ];

        renderWithLayoutDesigner(
            <LayoutDesignerRegion name="testRegion" />,
            { elements }
        );

        expect(screen.getByText("testRegion")).toBeDefined();
        expect(screen.queryByText("Other")).toBeNull();
    });

    it("should render multiple matching elements", () => {
        const elements: ILayoutDesignerElements[] = [
            { id: "a", region: "myRegion", component: <div>First</div> },
            { id: "b", region: "myRegion", component: <div>Second</div> },
            { id: "c", region: "myRegion", component: <div>Third</div> },
        ];

        renderWithLayoutDesigner(
            <LayoutDesignerRegion name="myRegion" />,
            { elements }
        );

        expect(screen.getByText("First")).toBeDefined();
        expect(screen.getByText("Second")).toBeDefined();
        expect(screen.getByText("Third")).toBeDefined();
    });
});
