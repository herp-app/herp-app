import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { enumerationItem, enumerationItemLabel, enumerationItems, toEnumerationItem } from "./enumerationItems.js";

/**
 * @file Specs of the enumeration item helpers: the label shorthand reads as `{ label }`, an item
 * document as itself (extra fields kept), anything else as no item; an unknown or missing key has no
 * item and no label.
 */

const holder = {
    items: {
        active: { label: "Active", color: "success", icon: "check_circle", order: 1 },
        draft: "Draft",
    },
};

describe("enumeration items", () => {
    it("reads the shorthand label as an item document", () => {
        assert.deepEqual(toEnumerationItem("Draft"), { label: "Draft" });
        assert.deepEqual(enumerationItem(holder, "draft"), { label: "Draft" });
    });

    it("reads an item document as itself, extra fields included", () => {
        assert.deepEqual(enumerationItem(holder, "active"), { label: "Active", color: "success", icon: "check_circle", order: 1 });
        assert.equal(enumerationItemLabel(holder, "active"), "Active");
    });

    it("has no item for an unknown, missing or inherited key", () => {
        assert.equal(enumerationItem(holder, "gone"), undefined);
        assert.equal(enumerationItem(holder, undefined), undefined);
        assert.equal(enumerationItem(holder, "toString"), undefined);
        assert.equal(enumerationItemLabel({}, "active"), undefined);
    });

    it("lists every item as a document and leaves out items of no known shape", () => {
        const mixed = { items: { a: "A", b: { label: "B" }, c: { color: "teal" } as unknown as string } };
        assert.deepEqual(enumerationItems(mixed), { a: { label: "A" }, b: { label: "B" } });
        assert.deepEqual(enumerationItems(undefined), {});
    });
});
