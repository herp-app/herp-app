import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { composeEffectiveSchema, mergeSchemaEntry, narrowingViolations } from "./composeEffectiveSchema.js";
import type { IField } from "../IFields.js";
import type { ISchema } from "../ISchema.js";
import { fieldTypeOf, toHid } from "../hid/index.js";

/**
 * @file Covers `composeEffectiveSchema`, `mergeSchemaEntry` and `narrowingViolations`. It checks how
 * own entries join inherited ones, how the order is stamped, and which overrides narrow or widen an
 * inherited entry.
 */

const makeField = (overrides: Partial<IField> & { fieldType: string }): IField => ({
    _hid: toHid(fieldTypeOf(overrides.fieldType), "000000000000000000000000"),
    type: "field",
    bundle: "TestBundle",
    name: "entry",
    label: "Entry",
    ...overrides,
} as IField);

describe("composeEffectiveSchema", () => {

    it("returns an empty composition for undefined inputs", () => {
        const result = composeEffectiveSchema(undefined, undefined);
        assert.deepEqual(result, { schema: {}, conflicts: [] });
    });

    it("adds own entries next to inherited ones", () => {
        const inherited: ISchema = { width: makeField({ fieldType: "number", name: "width" }) };
        const own: ISchema = { color: makeField({ fieldType: "string", name: "color" }) };
        const result = composeEffectiveSchema(inherited, own);
        assert.deepEqual(Object.keys(result.schema).sort(), ["color", "width"]);
        assert.equal(result.conflicts.length, 0);
    });

    it("orders inherited entries first by their order, then own additions by theirs, and restamps positions", () => {
        const inherited: ISchema = {
            depth: makeField({ fieldType: "number", name: "depth", order: 1 } as Partial<IField> & { fieldType: string }),
            width: makeField({ fieldType: "number", name: "width", order: 0 } as Partial<IField> & { fieldType: string }),
        };
        const own: ISchema = {
            // An own addition with a LOWER order than the inherited entries still
            // follows them — inherited and own never interleave.
            color: makeField({ fieldType: "string", name: "color", order: 0 } as Partial<IField> & { fieldType: string }),
            // A refinement keeps the slot of what it refines, whatever it states.
            width: makeField({ fieldType: "number", name: "width", label: "Width (mm)", order: 9 } as Partial<IField> & { fieldType: string }),
            finish: makeField({ fieldType: "string", name: "finish" }), // unordered: after the ordered own ones
            weight: makeField({ fieldType: "number", name: "weight", order: 1 } as Partial<IField> & { fieldType: string }),
        };
        const result = composeEffectiveSchema(inherited, own);
        assert.equal(result.conflicts.length, 0);
        assert.deepEqual(Object.keys(result.schema), ["width", "depth", "color", "weight", "finish"]);
        assert.deepEqual(
            Object.values(result.schema).map(entry => (entry as IField & { order?: number }).order),
            [0, 1, 2, 3, 4],
        );
        assert.equal(result.schema.width.label, "Width (mm)");
    });

    it("passes a schema without any order through unstamped, inherited before own", () => {
        const inherited: ISchema = { width: makeField({ fieldType: "number", name: "width" }) };
        const own: ISchema = { color: makeField({ fieldType: "string", name: "color" }) };
        const result = composeEffectiveSchema(inherited, own);
        assert.deepEqual(Object.keys(result.schema), ["width", "color"]);
        assert.deepEqual(result.schema, { ...inherited, ...own });
        assert.equal("order" in result.schema.width, false);
    });

    it("rejects a fieldType change and keeps the inherited entry", () => {
        const inherited: ISchema = { width: makeField({ fieldType: "number", name: "width" }) };
        const own: ISchema = { width: makeField({ fieldType: "string", name: "width" }) };
        const result = composeEffectiveSchema(inherited, own);
        assert.equal(result.conflicts.length, 1);
        assert.equal(result.conflicts[0].property, "fieldType");
        assert.equal((result.schema.width as IField).fieldType, "number"); // inherited wins
    });

    it("keeps the inherited reference target when the refinement only narrows the filter", () => {
        // Regression: an own entry stating only `reference.filter` must not drop
        // the inherited `reference.type` — that would be the maximal widening.
        const inherited: ISchema = {
            material: makeField({ fieldType: "reference", name: "material", reference: { type: "Content__masterdata__material" } } as Partial<IField> & { fieldType: string }),
        };
        const own: ISchema = {
            material: makeField({ fieldType: "reference", name: "material", reference: { filter: "aluminium" } } as Partial<IField> & { fieldType: string }),
        };
        const result = composeEffectiveSchema(inherited, own);
        assert.equal(result.conflicts.length, 0);
        const merged = result.schema.material as IField & { reference?: { type?: string; filter?: string } };
        assert.equal(merged.reference?.type, "Content__masterdata__material");
        assert.equal(merged.reference?.filter, "aluminium");
    });

    it("rejects retargeting an inherited reference", () => {
        const inherited: ISchema = {
            material: makeField({ fieldType: "reference", name: "material", reference: { type: "Content__masterdata__material" } } as Partial<IField> & { fieldType: string }),
        };
        const own: ISchema = {
            material: makeField({ fieldType: "reference", name: "material", reference: { type: "Content__masterdata__machine" } } as Partial<IField> & { fieldType: string }),
        };
        const result = composeEffectiveSchema(inherited, own);
        assert.equal(result.conflicts.length, 1);
        assert.equal(result.conflicts[0].property, "reference.type");
    });

    it("accepts an enumeration subset and rejects a superset", () => {
        const inherited: ISchema = {
            finish: makeField({ fieldType: "enumeration", name: "finish", items: { matte: "Matte", glossy: "Glossy" } } as Partial<IField> & { fieldType: string }),
        };
        const subset = composeEffectiveSchema(inherited, {
            finish: makeField({ fieldType: "enumeration", name: "finish", items: { matte: "Matte" } } as Partial<IField> & { fieldType: string }),
        });
        assert.equal(subset.conflicts.length, 0);
        assert.deepEqual(Object.keys((subset.schema.finish as IField & { items?: object }).items ?? {}), ["matte"]);

        const superset = composeEffectiveSchema(inherited, {
            finish: makeField({ fieldType: "enumeration", name: "finish", items: { matte: "Matte", satin: "Satin" } } as Partial<IField> & { fieldType: string }),
        });
        assert.equal(superset.conflicts.length, 1);
        assert.equal(superset.conflicts[0].property, "items");
    });

    it("does not treat prototype-chain keys as inherited enumeration options", () => {
        // Regression: `key in items` walked the prototype chain, so options named
        // like Object.prototype members slipped through as "inherited".
        const inherited: ISchema = {
            finish: makeField({ fieldType: "enumeration", name: "finish", items: { matte: "Matte" } } as Partial<IField> & { fieldType: string }),
        };
        const own: ISchema = {
            finish: makeField({ fieldType: "enumeration", name: "finish", items: { matte: "Matte", toString: "Sneaky" } } as Partial<IField> & { fieldType: string }),
        };
        const result = composeEffectiveSchema(inherited, own);
        assert.equal(result.conflicts.length, 1);
        assert.equal(result.conflicts[0].property, "items");
    });

    it("applies the narrowing rules inside a multiple's items", () => {
        const inherited: ISchema = {
            sizes: makeField({
                fieldType: "multiple", name: "sizes",
                items: makeField({ fieldType: "enumeration", name: "size", items: { s: "S", m: "M" } }),
            } as Partial<IField> & { fieldType: string }),
        };
        const widened = composeEffectiveSchema(inherited, {
            sizes: makeField({
                fieldType: "multiple", name: "sizes",
                items: makeField({ fieldType: "enumeration", name: "size", items: { s: "S", m: "M", xl: "XL" } }),
            } as Partial<IField> & { fieldType: string }),
        });
        assert.equal(widened.conflicts.length, 1);
        assert.equal(widened.conflicts[0].property, "items.items");

        const narrowed = composeEffectiveSchema(inherited, {
            sizes: makeField({
                fieldType: "multiple", name: "sizes",
                items: makeField({ fieldType: "enumeration", name: "size", items: { s: "S" } }),
            } as Partial<IField> & { fieldType: string }),
        });
        assert.equal(narrowed.conflicts.length, 0);
        const mergedItems = (narrowed.schema.sizes as IField & { items?: IField & { items?: object } }).items;
        assert.deepEqual(Object.keys(mergedItems?.items ?? {}), ["s"]);
    });

    it("accepts optional → required and rejects required → optional", () => {
        const inherited: ISchema = { width: makeField({ fieldType: "number", name: "width" }) }; // required
        const loosened = composeEffectiveSchema(inherited, { width: makeField({ fieldType: "number", name: "width", optional: true }) });
        assert.equal(loosened.conflicts.length, 1);
        assert.equal(loosened.conflicts[0].property, "optional");

        const optionalInherited: ISchema = { width: makeField({ fieldType: "number", name: "width", optional: true }) };
        const tightened = composeEffectiveSchema(optionalInherited, { width: makeField({ fieldType: "number", name: "width", optional: false }) });
        assert.equal(tightened.conflicts.length, 0);
    });

    it("treats an omitted property as inherited, not as a widening", () => {
        // An own entry stating only a tighter max must neither be rejected for
        // the untouched min nor lose it in the merged options.
        const inherited: ISchema = {
            width: makeField({ fieldType: "number", name: "width", options: { min: 0, max: 100 } } as Partial<IField> & { fieldType: string }),
        };
        const own: ISchema = {
            width: makeField({ fieldType: "number", name: "width", options: { max: 50 } } as Partial<IField> & { fieldType: string }),
        };
        const result = composeEffectiveSchema(inherited, own);
        assert.equal(result.conflicts.length, 0);
        assert.deepEqual((result.schema.width as IField).options, { min: 0, max: 50 });
    });

    it("reports every violation of an override, not only the first", () => {
        const inherited: ISchema = {
            width: makeField({ fieldType: "number", name: "width", options: { min: 0, max: 100 } } as Partial<IField> & { fieldType: string }),
        };
        const own: ISchema = {
            width: makeField({ fieldType: "number", name: "width", options: { min: -10, max: 200 } } as Partial<IField> & { fieldType: string }),
        };
        const result = composeEffectiveSchema(inherited, own);
        assert.deepEqual(result.conflicts.map(c => c.property).sort(), ["options.max", "options.min"]);
    });

    it("accepts narrowing a vocabulary's allowed terms and rejects widening them", () => {
        const inherited: ISchema = {
            size: makeField({ fieldType: "vocabulary", name: "size", vocabulary: "sizes", options: { allowedTerms: ["s", "m", "l"] } } as Partial<IField> & { fieldType: string }),
        };

        const narrowed = composeEffectiveSchema(inherited, {
            size: makeField({ fieldType: "vocabulary", name: "size", vocabulary: "sizes", options: { allowedTerms: ["s", "m"] } } as Partial<IField> & { fieldType: string }),
        });
        assert.equal(narrowed.conflicts.length, 0);
        assert.deepEqual((narrowed.schema.size as IField).options?.allowedTerms, ["s", "m"]);

        const widened = composeEffectiveSchema(inherited, {
            size: makeField({ fieldType: "vocabulary", name: "size", vocabulary: "sizes", options: { allowedTerms: ["s", "xl"] } } as Partial<IField> & { fieldType: string }),
        });
        assert.equal(widened.conflicts.length, 1);
        assert.equal(widened.conflicts[0].property, "options.allowedTerms");
    });

    it("rejects emptying an inherited allowed-terms restriction — empty means unrestricted", () => {
        const inherited: ISchema = {
            size: makeField({ fieldType: "vocabulary", name: "size", vocabulary: "sizes", options: { allowedTerms: ["s", "m"] } } as Partial<IField> & { fieldType: string }),
        };
        const result = composeEffectiveSchema(inherited, {
            size: makeField({ fieldType: "vocabulary", name: "size", vocabulary: "sizes", options: { allowedTerms: [] } } as Partial<IField> & { fieldType: string }),
        });
        assert.equal(result.conflicts.length, 1);
        assert.equal(result.conflicts[0].property, "options.allowedTerms");
    });

    it("treats an absent allowed-terms set as the whole vocabulary", () => {
        // Inherited without a subset: any own subset is a narrowing. Own
        // without a subset: the inherited one survives through the merge.
        const unrestricted: ISchema = {
            size: makeField({ fieldType: "vocabulary", name: "size", vocabulary: "sizes", options: {} } as Partial<IField> & { fieldType: string }),
        };
        const restricting = composeEffectiveSchema(unrestricted, {
            size: makeField({ fieldType: "vocabulary", name: "size", vocabulary: "sizes", options: { allowedTerms: ["s"] } } as Partial<IField> & { fieldType: string }),
        });
        assert.equal(restricting.conflicts.length, 0);

        const restricted: ISchema = {
            size: makeField({ fieldType: "vocabulary", name: "size", vocabulary: "sizes", options: { allowedTerms: ["s", "m"] } } as Partial<IField> & { fieldType: string }),
        };
        const silent = composeEffectiveSchema(restricted, {
            size: makeField({ fieldType: "vocabulary", name: "size", vocabulary: "sizes", options: { min: 0 } } as Partial<IField> & { fieldType: string }),
        });
        assert.equal(silent.conflicts.length, 0);
        assert.deepEqual((silent.schema.size as IField).options?.allowedTerms, ["s", "m"]);
    });

    it("rejects dropping an inherited unique constraint", () => {
        const inherited: ISchema = { sku: makeField({ fieldType: "string", name: "sku", unique: true }) };
        const result = composeEffectiveSchema(inherited, { sku: makeField({ fieldType: "string", name: "sku", unique: false }) });
        assert.equal(result.conflicts.length, 1);
        assert.equal(result.conflicts[0].property, "unique");
    });

    it("merges label and description refinements onto the inherited entry", () => {
        const inherited: ISchema = {
            width: makeField({ fieldType: "number", name: "width", label: "Width", options: { min: 0 } } as Partial<IField> & { fieldType: string }),
        };
        const own: ISchema = {
            width: makeField({ fieldType: "number", name: "width", label: "Width (mm)" } as Partial<IField> & { fieldType: string }),
        };
        const result = composeEffectiveSchema(inherited, own);
        assert.equal(result.conflicts.length, 0);
        const merged = result.schema.width as IField;
        assert.equal(merged.label, "Width (mm)");
        assert.deepEqual(merged.options, { min: 0 });
    });
});

describe("mergeSchemaEntry", () => {

    it("keeps inherited reference keys the override does not state", () => {
        const merged = mergeSchemaEntry(
            makeField({ fieldType: "reference", reference: { type: "Content__a", filter: "wide" } } as Partial<IField> & { fieldType: string }),
            makeField({ fieldType: "reference", reference: { filter: "narrow" } } as Partial<IField> & { fieldType: string }),
        ) as IField & { reference?: { type?: string; filter?: string } };
        assert.equal(merged.reference?.type, "Content__a");
        assert.equal(merged.reference?.filter, "narrow");
    });
});

describe("narrowingViolations", () => {

    it("is empty for an identical restatement", () => {
        const entry = makeField({ fieldType: "string", name: "color" });
        assert.deepEqual(narrowingViolations(entry, { ...entry }), []);
    });
});
