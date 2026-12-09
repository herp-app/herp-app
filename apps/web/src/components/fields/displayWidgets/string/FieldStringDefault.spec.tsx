// @vitest-environment jsdom
import type { IFieldString } from "herp-types";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { DataViewContext } from "../FieldDisplayLabel";
import FieldStringDefault from "./FieldStringDefault";

/**
 * @file Specs of the string display widget in a table cell: a long text is held to two lines and
 * keeps its full wording as the hover title; outside a table it is shown in full and keeps its
 * line breaks.
 */

const field = { _hid: "Field__string.6b0058000000000000000001", label: "Description", fieldType: "string" } as unknown as IFieldString;
const TEXT = "Sends the offer as a PDF to the customer and notes it in the inquiry's activity.";

afterEach(cleanup);

describe("FieldStringDefault in a table cell", () => {
    it("clamps the text to two lines and keeps it whole as the title", () => {
        const { container } = render(<DataViewContext.Provider value={true}>
            <FieldStringDefault value={TEXT} field={field} display={{ _hid: "" }} />
        </DataViewContext.Provider>);
        const clamped = container.querySelector("[data-clamp]");
        expect(clamped?.getAttribute("title")).toBe(TEXT);
    });

    it("shows the text unclamped outside a table", () => {
        const { container } = render(<FieldStringDefault value={TEXT} field={field} display={{ _hid: "" }} />);
        expect(container.querySelector("[data-clamp]")).toBeNull();
        expect(container.textContent).toContain(TEXT);
    });

    it("keeps the line breaks of a multi-line text outside a table", () => {
        const lines = "Artikelgröße:70x70 mm\nMaterial:Weiß IP5701G";
        const { container } = render(<FieldStringDefault value={lines} field={field} display={{ _hid: "" }} />);
        expect(container.querySelector("[data-lines]")?.textContent).toBe(lines);
    });

    it("does not keep line breaks in a table cell, where the text is clamped", () => {
        const { container } = render(<DataViewContext.Provider value={true}>
            <FieldStringDefault value={"a\nb"} field={field} display={{ _hid: "" }} />
        </DataViewContext.Provider>);
        expect(container.querySelector("[data-lines]")).toBeNull();
    });
});
