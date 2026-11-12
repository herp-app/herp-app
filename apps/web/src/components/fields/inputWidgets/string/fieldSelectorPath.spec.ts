import { describe, expect, it } from "vitest";
import type { IEntity } from "herp-types";
import { entityPathOf, fieldOptionsOf, selectionChanges } from "./fieldSelectorPath";

/**
 * @file Where the field selector reads its entity reference: a sibling of the edited field by name,
 * a path from the form root with a leading slash, or (as before) a dotted path from the root.
 */
describe("entityPathOf", () => {
    it("reads a sibling by its name", () => {
        expect(entityPathOf("entity", ["sources", "plugins", "0", "datetimeField"])).toBe("sources.plugins.0.entity");
    });

    it("reads a path from the form root when it starts with a slash, wherever the field sits", () => {
        expect(entityPathOf("/targetEntity", ["kind", "data", "outputFields", "2"])).toBe("targetEntity");
        expect(entityPathOf("/a.b", ["x"])).toBe("a.b");
    });

    it("keeps reading a dotted value from the root", () => {
        expect(entityPathOf("sources.entity", ["sources", "plugins", "0", "field"])).toBe("sources.entity");
    });
});

describe("fieldOptionsOf", () => {
    it("offers every field of the entity by key, labelled with its label", () => {
        const entity = { fields: { title: { label: "Title" }, sku: { label: "" }, total: "Field__number.6af3210e12a5b8a0c3e1f004" } } as unknown as IEntity;
        expect(fieldOptionsOf(entity)).toEqual([
            { key: "title", label: "Title" },
            { key: "sku", label: "sku" },
            { key: "total", label: "total" },
        ]);
    });

    it("offers nothing without an entity", () => {
        expect(fieldOptionsOf(undefined)).toEqual([]);
    });
});

describe("selectionChanges", () => {
    it("names the keys to add, in their order, and the items to remove, last first", () => {
        expect(selectionChanges(["a", "b", "c"], ["a", "c", "d", "e"])).toEqual({ added: ["d", "e"], removedIndexes: [1] });
        expect(selectionChanges(["a", "b", "c"], [])).toEqual({ added: [], removedIndexes: [2, 1, 0] });
        expect(selectionChanges([], ["x"])).toEqual({ added: ["x"], removedIndexes: [] });
    });
});
