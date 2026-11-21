// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Text, TEXT_VARIANT_STYLES, type TextProps } from "./Text";

/**
 * @file Specs of the herp-ui Text contract: every variant renders MUI's default element and one of
 * the six text styles, `component` overrides the element, and colour, truncation and alignment
 * arrive as data attributes. Rendered with react-dom into jsdom (no Testing Library).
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

function render(props: TextProps): HTMLElement {
    React.act(() => {
        root.render(<Text {...props}>Sample</Text>);
    });
    const element = container.firstElementChild;
    if (!(element instanceof HTMLElement)) {
        throw new Error("Text rendered no element");
    }
    return element;
}

describe("Text", () => {
    // A configuration can carry a misspelled variant; like MUI, Text then renders a plain <span>.
    it.each(["subtitle3", "constructor"])("renders an unknown variant %s as a <span> without a style", (variant) => {
        const element = render({ variant: variant as TextProps["variant"] });
        expect(element.tagName).toBe("SPAN");
        expect(element.dataset.style).toBeUndefined();
        expect(element.textContent).toBe("Sample");
    });

    it("renders body1 as a <p> in the body style by default", () => {
        const element = render({});
        expect(element.tagName).toBe("P");
        expect(element.dataset.style).toBe("body");
        expect(element.dataset.color).toBeUndefined();
    });

    it.each([
        ["h4", "H4", "title"],
        ["h5", "H5", "heading"],
        ["subtitle2", "H6", "bodyStrong"],
        ["body2", "P", "body"],
        ["caption", "SPAN", "caption"],
        ["overline", "SPAN", "label"],
        ["button", "SPAN", "bodyStrong"],
        ["title", "H1", "title"],
    ] as const)("maps %s to <%s> in the %s style", (variant, tagName, style) => {
        const element = render({ variant });
        expect(element.tagName).toBe(tagName);
        expect(element.dataset.style).toBe(style);
    });

    it("maps every MUI variant onto one of the six styles", () => {
        const styles = new Set(Object.values(TEXT_VARIANT_STYLES));
        expect([...styles].sort()).toEqual(["body", "bodyStrong", "caption", "heading", "label", "title"]);
    });

    it("lets component override the element and keeps the style", () => {
        const element = render({ variant: "h4", component: "h1" });
        expect(element.tagName).toBe("H1");
        expect(element.dataset.style).toBe("title");
    });

    it("leaves the font alone for variant inherit", () => {
        const element = render({ variant: "inherit", component: "span" });
        expect(element.dataset.style).toBeUndefined();
    });

    it("passes colour, truncation and alignment as data attributes", () => {
        const element = render({ color: "muted", noWrap: true, align: "right" });
        expect(element.dataset.color).toBe("muted");
        expect(element.dataset.noWrap).toBe("");
        expect(element.dataset.align).toBe("right");
    });
});
