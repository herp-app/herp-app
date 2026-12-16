import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bindingEntriesOf, bindingKeyOf, parseBindingKey } from "./bindingKey.js";

/**
 * @file Specs of the bindings key format: `<unit>/<path>` for a structure with lists (the unit by
 * stable item id or by one index per list level), the bare path for a structure without one, and
 * the entries of a stored bindings map. The calculator's `templateBindings` keys are the reference
 * data shape: they must parse unchanged.
 */

describe("parseBindingKey", () => {
    it("reads a unit addressed by its stable item id", () => {
        assert.deepEqual(parseBindingKey("Item.6aa7e4109a61225d938a993c/size.width", 2), { itemId: "Item.6aa7e4109a61225d938a993c", path: "size.width" });
        assert.deepEqual(parseBindingKey("Item.6aa7e4109a61225d938a993c/print.printFile", 1), { itemId: "Item.6aa7e4109a61225d938a993c", path: "print.printFile" });
    });

    it("keeps a legacy item id with dots and underscores as an id", () => {
        assert.deepEqual(
            parseBindingKey("Field_block_617a9e3febb331e5d79fbe5f_size.6321bc7fbbca73eeb85e97f1/size.height", 2),
            { itemId: "Field_block_617a9e3febb331e5d79fbe5f_size.6321bc7fbbca73eeb85e97f1", path: "size.height" },
        );
    });

    it("reads a unit addressed by position, one index per list level", () => {
        assert.deepEqual(parseBindingKey("0.1/size.width", 2), { indices: [0, 1], path: "size.width" });
        assert.deepEqual(parseBindingKey("3/manual.instruction", 1), { indices: [3], path: "manual.instruction" });
    });

    it("refuses a position whose index count does not match the list levels", () => {
        assert.equal(parseBindingKey("1/size.width", 2), undefined);
        assert.equal(parseBindingKey("0.1/size.width", 1), undefined);
    });

    it("accepts slashes inside the path, as the calculator does", () => {
        assert.deepEqual(parseBindingKey("Item.6aa7e4109a61225d938a993c/size/width", 2), { itemId: "Item.6aa7e4109a61225d938a993c", path: "size.width" });
    });

    it("reads the bare path of a structure without lists", () => {
        assert.deepEqual(parseBindingKey("print.printFile", 0), { path: "print.printFile" });
        assert.deepEqual(parseBindingKey("print/printFile", 0), { path: "print.printFile" });
    });

    it("refuses malformed keys", () => {
        assert.equal(parseBindingKey("", 0), undefined);
        assert.equal(parseBindingKey("size.width", 2), undefined);
        assert.equal(parseBindingKey("/size.width", 2), undefined);
        assert.equal(parseBindingKey("Item.6aa7e4109a61225d938a993c/", 2), undefined);
        assert.equal(parseBindingKey("Item.6aa7e4109a61225d938a993c/size..width", 2), undefined);
        assert.equal(parseBindingKey("_hid", 0), undefined);
    });
});

describe("bindingKeyOf", () => {
    it("writes the unit and the path, and round-trips through parseBindingKey", () => {
        const cases: Array<[Parameters<typeof bindingKeyOf>[0], number, string]> = [
            [{ itemId: "Item.6aa7e4109a61225d938a993c", path: "size.width" }, 2, "Item.6aa7e4109a61225d938a993c/size.width"],
            [{ indices: [0, 1], path: "size.width" }, 2, "0.1/size.width"],
            [{ path: "print.printFile" }, 0, "print.printFile"],
        ];
        for (const [target, levels, key] of cases) {
            assert.equal(bindingKeyOf(target), key);
            assert.deepEqual(parseBindingKey(key, levels), target);
        }
    });

    it("prefers the item id over the position", () => {
        assert.equal(bindingKeyOf({ itemId: "Item.6aa7e4109a61225d938a993c", indices: [2], path: "manual.instruction" }), "Item.6aa7e4109a61225d938a993c/manual.instruction");
    });
});

describe("bindingEntriesOf", () => {
    it("lists target and expression pairs, leaving out the map's id, removed and empty entries", () => {
        const stored = {
            _hid: "KeyValue.6aa7cd3c53cff15fc88f67a6",
            "Item.6aa7e4109a61225d938a993c/size.width": "{{context(hostContext:/attributes/breite)}}",
            "Item.6aa7e4109a61225d938a993c/size.height": null,
            "0.1/size.gap": "  ",
            "0.0/size.height": "{{context(hostContext:/qty;)}}",
            broken: 12,
        };
        assert.deepEqual(bindingEntriesOf(stored), [
            ["Item.6aa7e4109a61225d938a993c/size.width", "{{context(hostContext:/attributes/breite)}}"],
            ["0.0/size.height", "{{context(hostContext:/qty;)}}"],
        ]);
    });

    it("treats anything but a map as no bindings", () => {
        assert.deepEqual(bindingEntriesOf(null), []);
        assert.deepEqual(bindingEntriesOf(undefined), []);
        assert.deepEqual(bindingEntriesOf(["a"]), []);
        assert.deepEqual(bindingEntriesOf("x"), []);
    });
});
