// @vitest-environment jsdom
import type { IFieldMultiple, IFieldsDisplayDefaultConfiguration } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import FieldMultipleDefault from "./FieldMultipleDefault";

/**
 * @file Unit tests of the default list display widget: the entries form a list with one list item
 * per entry, so the spacing between entries is the list's and each entry reads as its own block.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

vi.mock("../../FieldDisplay", () => ({
    default: ({ value }: { value: unknown }) => <>{String(value)}</>,
}));

const field = {
    _hid: "Field__multiple.6aff0d1e50f9ed18c0c10e0b",
    type: "field",
    fieldType: "multiple",
    name: "addresses",
    label: "Addresses",
    items: { _hid: "Field__string.6aff0d1e50f9ed18c0c10e0c", type: "field", fieldType: "string", name: "address", label: "Address" },
} as unknown as IFieldMultiple;
const display = {} as IFieldsDisplayDefaultConfiguration;

describe("FieldMultipleDefault display widget", () => {
    afterEach(cleanup);

    it("renders the entries as a list with one item per entry", () => {
        render(<FieldMultipleDefault field={field} display={display} value={["One", "Two", "Three"]} />);

        const list = screen.getByRole("list");
        const items = screen.getAllByRole("listitem");
        expect(items.map((item) => item.textContent)).toEqual(["One", "Two", "Three"]);
        items.forEach((item) => expect(item.parentElement).toBe(list));
    });

    it("renders no list without entries", () => {
        render(<FieldMultipleDefault field={field} display={display} value={[]} />);

        expect(screen.queryByRole("list")).toBeNull();
    });
});
