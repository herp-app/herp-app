// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FieldRow } from "../FieldRow/FieldRow";
import { FieldRowList } from "./FieldRowList";

/**
 * @file Specs of the FieldRowList contract: it renders its rows in one root with the caller's layout
 * class, and a FieldRow marks its mode for the list's lines (`data-field-row`) and draws no divider of
 * its own. The lines themselves are CSS (FieldRowList.module.css). Rendered with react-dom into jsdom.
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

describe("FieldRowList", () => {
    it("holds its rows in one root with the caller's class", () => {
        React.act(() => {
            root.render(
                <FieldRowList className="grid">
                    <FieldRow label="Width">57 mm</FieldRow>
                    <FieldRow label="Height">52 mm</FieldRow>
                </FieldRowList>,
            );
        });
        const list = container.firstElementChild;
        expect(list?.classList.contains("grid")).toBe(true);
        expect(list?.children).toHaveLength(2);
    });

    it("lets a FieldRow mark its mode and draw no divider of its own", () => {
        React.act(() => {
            root.render(
                <>
                    <FieldRow label="Width">57 mm</FieldRow>
                    <FieldRow label="Height" htmlFor="height"><input id="height" /></FieldRow>
                </>,
            );
        });
        const rows = Array.from(container.children);
        expect(rows.map((row) => row.getAttribute("data-field-row"))).toEqual(["read", "edit"]);
        expect(rows.some((row) => row.hasAttribute("data-divider"))).toBe(false);
    });
});
