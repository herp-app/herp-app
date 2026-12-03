import { describe, expect, it } from "vitest";
import type { IEntity } from "herp-types";
import { entityPathOf, fieldOptionsOf, selectedKeysOf, selectionChanges } from "./fieldSelectorPath";
import type { IFieldOption } from "./fieldSelectorPath";

/**
 * @file Where the field selector reads its entity reference: a sibling of the edited field by name,
 * a path from the form root with a leading slash, or (as before) a dotted path from the root. And
 * which keys a multiple selection gives: the picked options, plus typed paths when the widget
 * allows them and the path is well formed, starts at a field of the entity and names nothing reserved.
 * The record keys `_label` and `_hid` are taken as a whole path too, since every record has them.
 * With a list of field types only the fields of these types are offered.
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

    describe("with a list of field types", () => {
        const entity = {
            fields: {
                title: { label: "Title", fieldType: "string" },
                amount: { label: "Amount", fieldType: "number" },
                positions: { label: "Positions", fieldType: "multiple" },
                total: "Field__number.6af3210e12a5b8a0c3e1f004",
                customer: "Field__reference.6af3210e12a5b8a0c3e1f005",
                odd: "Entity.6af3210e12a5b8a0c3e1f006",
            },
        } as unknown as IEntity;

        it("offers only the fields of these types, a bare hid typed from its hid", () => {
            expect(fieldOptionsOf(entity, ["string", "number"]).map((option) => option.key)).toEqual(["title", "amount", "total"]);
            expect(fieldOptionsOf(entity, ["reference"]).map((option) => option.key)).toEqual(["customer"]);
        });

        it("offers every field without a list and with an empty one", () => {
            const all = ["title", "amount", "positions", "total", "customer", "odd"];
            expect(fieldOptionsOf(entity).map((option) => option.key)).toEqual(all);
            expect(fieldOptionsOf(entity, []).map((option) => option.key)).toEqual(all);
        });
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

describe("selectedKeysOf", () => {
    const options: IFieldOption[] = [
        { key: "title", label: "Title" },
        { key: "customer", label: "Customer" },
        { key: "order-no", label: "Order number" },
    ];

    it("gives the keys of the picked options, also of one the entity no longer has", () => {
        expect(selectedKeysOf([options[0], { key: "gone", label: "gone" }], options, false)).toEqual(["title", "gone"]);
    });

    it("drops every typed value while paths are off", () => {
        expect(selectedKeysOf([options[0], "customer._label", "customer"], options, false)).toEqual(["title"]);
    });

    it("takes a typed path that starts at a field of the entity, trimmed", () => {
        expect(selectedKeysOf([options[0], "  customer._label "], options, true)).toEqual(["title", "customer._label"]);
        expect(selectedKeysOf(["customer.address.city", "order-no", "order-no.sub-key"], options, true)).toEqual(["customer.address.city", "order-no", "order-no.sub-key"]);
    });

    it("drops empty and duplicate entries", () => {
        expect(selectedKeysOf(["", "   ", "customer._label", "customer._label", options[0], "title"], options, true)).toEqual(["customer._label", "title"]);
    });

    it.each(["_label", "_hid", "  _label "])("takes the record key %s as a whole path, though the entity has no field of that name", (typed) => {
        expect(selectedKeysOf([options[0], typed], options, true)).toEqual(["title", typed.trim()]);
    });

    it("drops a record key while paths are off", () => {
        expect(selectedKeysOf(["_label", "_hid"], options, false)).toEqual([]);
    });

    it.each(["_label.name", "_hid.x", "_id", "_labels", "tenant", "_Label"])("refuses %s: a record key is taken only as the whole path", (typed) => {
        expect(selectedKeysOf([typed], options, true)).toEqual([]);
    });

    it.each(["unknown.name", "customer.", ".customer", "customer..name", "customer name", "customer.na me", "customer/name", "customer.$gt", "customer[0]"])(
        "refuses %s: no path, or no field of the entity at its start",
        (typed) => {
            expect(selectedKeysOf([typed], options, true)).toEqual([]);
        },
    );

    it.each(["__proto__", "constructor", "prototype", "toString", "hasOwnProperty", "valueOf", "isPrototypeOf", "__defineGetter__"])(
        "refuses a path with the reserved segment %s, also when the entity has a field of that name",
        (reserved) => {
            const withReserved: IFieldOption[] = [...options, { key: reserved, label: reserved }];
            expect(selectedKeysOf([`customer.${reserved}`], withReserved, true)).toEqual([]);
            expect(selectedKeysOf([`customer.${reserved}.name`], withReserved, true)).toEqual([]);
            expect(selectedKeysOf([reserved], withReserved, true)).toEqual([]);
            expect(selectedKeysOf([`${reserved}.name`], withReserved, true)).toEqual([]);
        },
    );
});
