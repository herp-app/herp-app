import {
    booleanSetting,
    choiceSetting,
    fromEnd,
    isEmptyListItem,
    itemsInput,
    listIncludes,
    listInput,
    newListItems,
    requiredListIndex,
    sameListItem,
} from "./listValues.js";

/**
 * @file Unit tests of the list nodes' shared value helpers: item equality (by value, by `_hid`
 * incl. a hid string against its record, deep for other objects), empty items, the list/items
 * input normalisation, merging without duplicates, the index reader and the strict settings.
 */

describe("listValues", () => {
    describe("sameListItem", () => {
        it("compares strings, numbers and booleans by value without coercion", () => {
            expect(sameListItem("a", "a")).toBe(true);
            expect(sameListItem(5, 5)).toBe(true);
            expect(sameListItem(true, true)).toBe(true);
            expect(sameListItem("5", 5)).toBe(false);
            expect(sameListItem(0, false)).toBe(false);
            expect(sameListItem(null, undefined)).toBe(false);
        });

        it("compares records by _hid — a hid string equals the record it names", () => {
            const hid = "Content__crm__customers.0123456789abcdef01234567";
            expect(sameListItem({ _hid: hid, name: "A" }, { _hid: hid, name: "changed" })).toBe(true);
            expect(sameListItem(hid, { _hid: hid, name: "A" })).toBe(true);
            expect(sameListItem({ _hid: hid }, hid)).toBe(true);
            expect(sameListItem({ _hid: hid }, { _hid: `${hid}0` })).toBe(false);
            expect(sameListItem({ _hid: hid }, { name: "A" })).toBe(false);
        });

        it("compares other objects and arrays deeply", () => {
            expect(sameListItem({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true);
            expect(sameListItem({ a: 1 }, { a: 2 })).toBe(false);
            expect(sameListItem([1, 2], [1, 2])).toBe(true);
            expect(sameListItem([1, 2], [2, 1])).toBe(false);
        });

        it("listIncludes uses the same equality", () => {
            expect(listIncludes(["x", { _hid: "Content__a__b.1" }], "Content__a__b.1")).toBe(true);
            expect(listIncludes([1, 2], "1")).toBe(false);
        });
    });

    it("treats undefined, null and empty text as empty items", () => {
        expect([undefined, null, "", 0, false, " ", [], {}].map(isEmptyListItem))
            .toEqual([true, true, true, false, false, false, false, false]);
    });

    it("normalises list and items inputs into fresh arrays", () => {
        const source = ["a", "b"];
        const list = listInput(source);
        expect(list).toEqual(["a", "b"]);
        expect(list).not.toBe(source);
        expect(listInput(undefined)).toEqual([]);
        expect(listInput(null)).toEqual([]);
        expect(listInput("")).toEqual([]);
        expect(listInput("one")).toEqual(["one"]);

        expect(itemsInput(undefined)).toEqual([]);
        expect(itemsInput(null)).toEqual([null]);
        expect(itemsInput("x")).toEqual(["x"]);
        expect(itemsInput([["nested"], "x"])).toEqual([["nested"], "x"]);
    });

    it("newListItems skips items already in the list and repeats among the new ones", () => {
        const list = ["a", { _hid: "Content__a__b.1" }, "a"];
        expect(newListItems(list, ["b", "a", "Content__a__b.1", "b", "c"])).toEqual(["b", "c"]);
        // The list's own duplicates are left alone.
        expect(list).toEqual(["a", { _hid: "Content__a__b.1" }, "a"]);
    });

    it("reads whole-number indexes and counts negative ones from the end", () => {
        expect(requiredListIndex("Test node", 2, "here")).toBe(2);
        expect(requiredListIndex("Test node", "-1", "here")).toBe(-1);
        expect(() => requiredListIndex("Test node", undefined, "for the position")).toThrow(/requires an `index` input for the position/);
        expect(() => requiredListIndex("Test node", 1.5, "here")).toThrow(/whole number/);
        expect(() => requiredListIndex("Test node", "first", "here")).toThrow(/whole number/);
        expect(fromEnd(-1, 3)).toBe(2);
        expect(fromEnd(1, 3)).toBe(1);
        expect(fromEnd(-5, 3)).toBe(-2);
    });

    it("reads settings strictly", () => {
        expect(booleanSetting("Test node", {}, "flag", true)).toBe(true);
        expect(booleanSetting("Test node", { flag: false }, "flag", true)).toBe(false);
        expect(() => booleanSetting("Test node", { flag: "yes" }, "flag", true)).toThrow(/true or false/);
        expect(choiceSetting("Test node", {}, "pick", ["a", "b"], "a")).toBe("a");
        expect(choiceSetting("Test node", { pick: "b" }, "pick", ["a", "b"], "a")).toBe("b");
        expect(() => choiceSetting("Test node", { pick: "c" }, "pick", ["a", "b"], "a")).toThrow(/one of a, b/);
    });
});
