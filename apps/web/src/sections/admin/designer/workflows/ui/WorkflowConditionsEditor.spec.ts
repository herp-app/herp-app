import { describe, expect, it } from "vitest";
import type { IFilter } from "herp-types";
import type { ConditionFieldOption } from "../nodeOutputSchemas";
import { buildConditionsFilterSchema, conditionsToFilter, isLossyConditions } from "./WorkflowConditionsEditor";
import { buildIFilterFromState, buildStateFromIFilter } from "../../../../../components/filter/filterWidget/filterWidgetConverter";
import { FILTER_DEFAULT_FIELD_KEY } from "../../../../../components/filter/filterWidget/useFilterSchema";

/** The per-path operator blocks of a built filter schema (the shape
 *  useFilterSchema reads). */
type SchemaBlocks = Record<string, {
    label: string;
    group?: string;
    fields: Record<string, { fieldType?: string; items?: { fieldType?: string } }>;
}>;

function schemaBlocks(schema: IFilter): SchemaBlocks {
    return (schema as unknown as { filters: { items: { fields: SchemaBlocks } } }).filters.items.fields;
}

/** The save path of the builder: config.conditions → FilterWidget state →
 *  back to the persisted plain mingo object (what an edit round trip through
 *  the editor helpers yields). */
function roundtrip(conditions: unknown): Record<string, unknown> | undefined {
    const filter = conditionsToFilter(conditions);
    if (!filter) return undefined;
    return buildIFilterFromState(buildStateFromIFilter(filter))?.fields as Record<string, unknown> | undefined;
}

describe("conditions roundtrip through the editor helpers", () => {
    it("keeps a context-path keyed condition intact", () => {
        const conditions = { "trigger.data.amount": { $gt: 5 }, "vars.counter": { $eq: 2 } };
        expect(isLossyConditions(conditions)).toBe(false);
        expect(roundtrip(conditions)).toEqual(conditions);
    });

    it("keeps a computed {{…}} keyed condition intact", () => {
        const conditions = { "{{date(HH)}}": { $gte: 8 } };
        expect(isLossyConditions(conditions)).toBe(false);
        expect(roundtrip(conditions)).toEqual(conditions);
    });

    it("normalizes short-form literals to $eq — semantically identical, not lossy", () => {
        const conditions = { "trigger.data.kind": "order" };
        expect(isLossyConditions(conditions)).toBe(false);
        expect(roundtrip(conditions)).toEqual({ "trigger.data.kind": { $eq: "order" } });
    });

    it("flags constructs the builder cannot show as lossy (raw JSON fallback)", () => {
        expect(isLossyConditions({ $or: [{ "vars.a": 1 }, { "vars.b": 2 }] })).toBe(true);
        expect(isLossyConditions({ "vars.a": { $regex: "^x" } })).toBe(true);
        expect(isLossyConditions("{broken json")).toBe(true);
    });

    it("treats absent and empty conditions as representable", () => {
        expect(isLossyConditions(undefined)).toBe(false);
        expect(isLossyConditions({})).toBe(false);
        expect(conditionsToFilter({})).toBeUndefined();
    });
});

describe("buildConditionsFilterSchema", () => {
    it("builds one grouped operator block per path option plus the freeSolo wildcard", () => {
        const fields = schemaBlocks(buildConditionsFilterSchema([
            { path: "trigger.data.amount", label: "trigger.data.amount", group: "trigger" },
            { path: "loop.index", label: "loop.index", group: "loop" },
        ]));

        expect(Object.keys(fields)).toEqual(["trigger.data.amount", "loop.index", FILTER_DEFAULT_FIELD_KEY]);
        // Explicit group + path-as-label drive the grouped autocomplete.
        expect(fields["trigger.data.amount"].group).toBe("trigger");
        expect(fields["trigger.data.amount"].label).toBe("trigger.data.amount");
        // UNTYPED options carry the generic operator set…
        expect(Object.keys(fields["loop.index"].fields)).toEqual(
            ["$eq", "$ne", "$gt", "$gte", "$lt", "$lte", "$in", "$exists"]);
        // …like the wildcard block freeSolo paths fall back to.
        expect(Object.keys(fields[FILTER_DEFAULT_FIELD_KEY].fields)).toEqual(
            ["$eq", "$ne", "$gt", "$gte", "$lt", "$lte", "$in", "$exists"]);
    });

    const typedOptions: ConditionFieldOption[] = [
        { path: "nodes.n1.total", label: "nodes.n1.total", group: "nodes", fieldType: "number" },
        { path: "trigger.kind", label: "trigger.kind", group: "trigger", fieldType: "string" },
        { path: "nodes.n2.result", label: "nodes.n2.result", group: "nodes", fieldType: "boolean" },
        { path: "trigger.at", label: "trigger.at", group: "trigger", fieldType: "date" },
        { path: "trigger.content", label: "trigger.content", group: "trigger", fieldType: "unknown" },
    ];

    it("derives each path's operator list from its fieldType like normal filters", () => {
        const fields = schemaBlocks(buildConditionsFilterSchema(typedOptions));
        // Mirror of the api's conditionsPerField (FilterUtils, form mode).
        expect(Object.keys(fields["nodes.n1.total"].fields)).toEqual(["$eq", "$gt", "$gte", "$lt", "$lte", "$exists"]);
        expect(Object.keys(fields["trigger.kind"].fields)).toEqual(["$eq", "$regex", "$exists"]);
        expect(Object.keys(fields["nodes.n2.result"].fields)).toEqual(["$eq", "$ne"]);
        expect(Object.keys(fields["trigger.at"].fields)).toEqual(["$gt", "$lt", "$exists"]);
        // A declared `unknown` type keeps the generic treatment.
        expect(Object.keys(fields["trigger.content"].fields)).toEqual(
            ["$eq", "$ne", "$gt", "$gte", "$lt", "$lte", "$in", "$exists"]);
    });

    it("types the value editors by the path's fieldType", () => {
        const fields = schemaBlocks(buildConditionsFilterSchema(typedOptions));
        expect(fields["nodes.n1.total"].fields.$eq.fieldType).toBe("number");
        expect(fields["nodes.n1.total"].fields.$gte.fieldType).toBe("number");
        expect(fields["trigger.kind"].fields.$eq.fieldType).toBe("string");
        // $regex takes the pattern as text, $exists is a boolean toggle.
        expect(fields["trigger.kind"].fields.$regex.fieldType).toBe("string");
        expect(fields["trigger.kind"].fields.$exists.fieldType).toBe("boolean");
        expect(fields["nodes.n2.result"].fields.$eq.fieldType).toBe("boolean");
        expect(fields["trigger.at"].fields.$gt.fieldType).toBe("date");
        // Generic blocks keep raw editors: unknown values, unknown $in items.
        expect(fields["trigger.content"].fields.$eq.fieldType).toBe("unknown");
        expect(fields["trigger.content"].fields.$in.fieldType).toBe("multiple");
        expect(fields["trigger.content"].fields.$in.items?.fieldType).toBe("unknown");
    });
});

describe("isLossyConditions with typed field options", () => {
    const options: ConditionFieldOption[] = [
        { path: "nodes.n1.total", label: "nodes.n1.total", group: "nodes", fieldType: "number" },
        { path: "trigger.kind", label: "trigger.kind", group: "trigger", fieldType: "string" },
    ];

    it("flags operators the key's type does not offer (no silent drop on save)", () => {
        // Numbers offer no $ne — an edit round trip would silently drop it.
        expect(isLossyConditions({ "nodes.n1.total": { $ne: 5 } }, options)).toBe(true);
        expect(isLossyConditions({ "nodes.n1.total": { $gte: 5 } }, options)).toBe(false);
        // Strings offer no orderings.
        expect(isLossyConditions({ "trigger.kind": { $gt: "a" } }, options)).toBe(true);
    });

    it("accepts and round trips $regex on string-typed paths", () => {
        const conditions = { "trigger.kind": { $regex: "^ord" } };
        expect(isLossyConditions(conditions, options)).toBe(false);
        expect(roundtrip(conditions)).toEqual(conditions);
    });

    it("keeps untyped and computed keys on the generic operator set", () => {
        expect(isLossyConditions({ "vars.a": { $gt: 5 } }, options)).toBe(false);
        expect(isLossyConditions({ "{{date(HH)}}": { $gte: 8 } }, options)).toBe(false);
        // $regex stays raw-editor-only outside typed string paths.
        expect(isLossyConditions({ "vars.a": { $regex: "^x" } }, options)).toBe(true);
    });
});
