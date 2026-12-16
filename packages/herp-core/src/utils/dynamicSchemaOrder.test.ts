import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { entryOrder, nextEntryOrder, sortedSchemaEntries, sortSchema, withPositionalOrder } from "./dynamicSchemaOrder.js";
import type { IField } from "herp-types";
import type { ISchema } from "herp-types";

/**
 * @file Tests of the order of dynamic schema entries.
 */

const makeField = (name: string, order?: number): IField => ({
    _hid: `Field__string.000000000000000000000000`,
    type: "field",
    bundle: "TestBundle",
    fieldType: "string",
    name,
    label: name,
    ...(order !== undefined ? { order } : {}),
} as IField);

describe("dynamicSchemaOrder", () => {

    it("sorts entries ascending by order regardless of key insertion order", () => {
        const schema: ISchema = { c: makeField("c", 2), a: makeField("a", 0), b: makeField("b", 1) };
        assert.deepEqual(sortedSchemaEntries(schema).map(([key]) => key), ["a", "b", "c"]);
        assert.deepEqual(Object.keys(sortSchema(schema)), ["a", "b", "c"]);
    });

    it("keeps insertion order for equal orders (stable)", () => {
        const schema: ISchema = { x: makeField("x", 1), y: makeField("y", 1), z: makeField("z", 0) };
        assert.deepEqual(sortedSchemaEntries(schema).map(([key]) => key), ["z", "x", "y"]);
    });

    it("places entries without an order after the ordered ones, in insertion order", () => {
        const schema: ISchema = {
            legacyB: makeField("legacyB"),
            second: makeField("second", 5),
            legacyA: makeField("legacyA"),
            first: makeField("first", 1),
        };
        assert.deepEqual(sortedSchemaEntries(schema).map(([key]) => key), ["first", "second", "legacyB", "legacyA"]);
    });

    it("tolerates a missing map and non-numeric orders", () => {
        assert.deepEqual(sortedSchemaEntries(undefined), []);
        assert.deepEqual(sortSchema(null), {});
        assert.equal(entryOrder({ order: "3" }), undefined);
        assert.equal(entryOrder({ order: Number.NaN }), undefined);
        assert.equal(entryOrder({ order: 3 }), 3);
        assert.equal(entryOrder("Field__string.000000000000000000000000"), undefined);
    });

    it("appends one past the highest order, starting at zero", () => {
        assert.equal(nextEntryOrder(undefined), 0);
        assert.equal(nextEntryOrder({ a: makeField("a") }), 0);
        assert.equal(nextEntryOrder({ a: makeField("a", 4), b: makeField("b", 2) }), 5);
    });

    it("renumbers entries to their position without mutating the input", () => {
        const a = makeField("a", 7);
        const b = makeField("b");
        const out = withPositionalOrder([["b", b], ["a", a]]) as Record<string, IField & { order?: number }>;
        assert.deepEqual(Object.keys(out), ["b", "a"]);
        assert.equal(out.b.order, 0);
        assert.equal(out.a.order, 1);
        assert.equal((a as IField & { order?: number }).order, 7);
        assert.equal("order" in b, false);
    });
});
