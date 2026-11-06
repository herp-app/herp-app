// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Stack } from "../Stack/Stack";
import { Grid } from "./Grid";

/**
 * @file Specs of the herp-ui layout primitives: Stack turns MUI's spacing units into the token key of
 * its gap and keeps the default column without attributes, Grid passes its spans as custom properties
 * and its spacing only on a container. Rendered with react-dom into jsdom (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
});

function renderElement(element: React.ReactElement): HTMLElement {
    React.act(() => {
        root.render(element);
    });
    const rendered = container.firstElementChild;
    if (!(rendered instanceof HTMLElement)) {
        throw new Error("nothing rendered");
    }
    return rendered;
}

describe("Stack", () => {
    it("is a column without spacing by default", () => {
        const element = renderElement(<Stack />);
        expect(element.tagName).toBe("DIV");
        expect(element.dataset.direction).toBe("column");
        expect(element.dataset.spacing).toBeUndefined();
    });

    it("turns MUI spacing units into the token key", () => {
        const element = renderElement(<Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" component="ul" />);
        expect(element.tagName).toBe("UL");
        expect(element.dataset.direction).toBe("row");
        expect(element.dataset.spacing).toBe("1-5");
        expect(element.dataset.align).toBe("center");
        expect(element.dataset.wrap).toBe("");
    });
});

describe("Grid", () => {
    it("passes the spans of an item as custom properties", () => {
        const element = renderElement(<Grid item xs={12} md={6} style={{ order: 2 }} />);
        expect(element.style.getPropertyValue("--herp-grid-xs")).toBe("12");
        expect(element.style.getPropertyValue("--herp-grid-md")).toBe("6");
        expect(element.style.getPropertyValue("--herp-grid-sm")).toBe("");
        expect(element.style.order).toBe("2");
    });

    it("sets spacing only on a container", () => {
        expect(renderElement(<Grid container spacing={2} />).dataset.spacing).toBe("2");
        expect(renderElement(<Grid item spacing={2} />).dataset.spacing).toBeUndefined();
    });
});
