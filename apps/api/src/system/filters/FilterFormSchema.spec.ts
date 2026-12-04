import { jest } from "@jest/globals";
import type { IField } from "../fields/Field.js";
import type { IFieldDateRange } from "../fields/fields/FieldDateRange.js";
import type { IFields } from "../fields/fields/index.js";
import type { ISchema } from "../schemas/ISchema.js";
import type SchemaType from "../schemas/Schema.js";
import type { IFilter } from "./Filter.js";

// A measure reads its units from ListService, which loads lists through ConfigurationService
const getConfigurationsByType = jest.fn<() => Promise<Array<unknown>>>().mockResolvedValue([]);
jest.unstable_mockModule("../configurations/ConfigurationService.js", () => ({
    default: { getInstance: () => ({ getConfigurationsByType }) },
}));

const { default: ConfigurationGenerator } = await import("../../../test/ConfigurationGenerator.js");
const { default: ListService } = await import("../lists/ListService.js");
const { default: Schema } = await import("../schemas/Schema.js");
const { default: FilterFormSchema, withoutFiltersOn } = await import("./FilterFormSchema.js");

/**
 * @file Tests of the filter FORM schema served to the filter widget: one condition block per
 * field with its per-type operators, incl. `$exists` on a backwards-reference list, and the parts
 * of a composite. A dateRange offers only start, end and all-day, never the field itself, also in
 * a document and in lists at any depth. A measure offers its parts, and a list of measures keeps
 * its own condition. Nothing below a keyValue is offered. `withoutFiltersOn` takes the filters on
 * one field out of a served definition, with every path below it.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

beforeAll(async () => {
    await ListService.getInstance().init();
});

/** A measure field of the duration dimension. */
function measureField(name: string): IField {
    return {
        _hid: "Field__measure.6a8d70b988ae3a513fa03f70",
        type: "field",
        bundle: BUNDLE,
        fieldType: "measure",
        name,
        label: "Price",
        optional: true,
        options: { dimension: "duration" },
    } as IField;
}

/** A list of `items`. */
function listField(name: string, items: IField): IField {
    return { ...ConfigurationGenerator.fields.fieldMultiple(items as IFields), name, label: "List", optional: true };
}

/** A keyValue whose entries are `items`. */
function keyValueField(name: string, items: IField): IField {
    return {
        _hid: "Field__keyValue.6a8d70b988ae3a513fa03f76",
        type: "field",
        bundle: BUNDLE,
        fieldType: "keyValue",
        name,
        label: "Entries",
        optional: true,
        items,
    } as IField;
}

/** A dateRange field. Its parts come from the field type. */
function dateRangeField(name: string): IFieldDateRange {
    return {
        _hid: "Field__dateRange.6b06c55c86fc6e5d1745b3b0",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "dateRange",
        name,
        label: "Range",
        optional: true,
    };
}

/** The condition blocks of a filter form, by their path. */
function formBlocks(schema: SchemaType): Record<string, { label: string; fields: Record<string, unknown> }> {
    return new FilterFormSchema(schema).getDefinition().filters.items["fields"] as Record<string, { label: string; fields: Record<string, unknown> }>;
}
describe("Testing FilterFormSchema", () => {

    it("get a filter schema out of a schema", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterFormSchema(schema);

        expect(filterSchema.name).toEqual("FilterFormTest");
        
        expect(filterSchema.getDefinition()).toHaveProperty("filters");
        expect(filterSchema.getDefinition().filters.fieldType).toBe("multiple");
        expect(filterSchema.getDefinition().filters.items["fieldType"]).toBe("block");
        expect(filterSchema.getDefinition().filters.items["fields"]).toHaveProperty("title");
        expect(filterSchema.getDefinition().filters.items["fields"]).toHaveProperty("enum");
        expect(filterSchema.getDefinition().filters.items["fields"]["enum"]).not.toHaveProperty("$eq");
        expect(filterSchema.getDefinition().filters.items["fields"]).toHaveProperty("bol");
        expect(() => {
            filterSchema.build({
                fields: {
                    title: {$eq: "Test"},
                    enum: {$in: ["one"]},
                    bol: {$eq: true},
                }
            });
        }).not.toThrow();

    });

    it("offers $in and $exists (has / has no referencing record) for a backwards-reference list", () => {
        const schema = new Schema("Test").load({
            customers: ConfigurationGenerator.fields.fieldMultiple({
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "referenceBackwards",
                name: "customerBack",
                label: "Customers",
                reference: { type: "Content__repro__customers", field: "Field__reference.657b2407a7c3fb2008e1c2ff", fieldKey: "addresses", multiple: true },
            }),
        });

        const block = new FilterFormSchema(schema).getDefinition().filters.items["fields"]["customers"] as { fields: Record<string, unknown> };

        expect(Object.keys(block.fields)).toEqual(["$not", "$in", "$exists"]);
    });

    it("offers only start, end and all-day of a dateRange, never the field itself", () => {
        const schema = new Schema("Test").load({
            title: { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
            range: dateRangeField("range"),
        });

        const blocks = formBlocks(schema);

        expect(Object.keys(blocks).filter((path) => path.startsWith("range"))).toEqual(["range/start", "range/end", "range/allDay"]);
        expect(blocks).toHaveProperty("title");
        // The parts keep the operators of their own type
        expect(Object.keys(blocks["range/start"].fields)).toEqual(["$not", "$gt", "$lt", "$exists"]);
        expect(Object.keys(blocks["range/allDay"].fields)).toEqual(["$not", "$eq", "$ne"]);
        expect(blocks["range/start"].label).toBe("{{t(Range)}} - {{t(Start)}}");
    });

    it("offers the parts of a dateRange inside a list and never the range itself inside a document", () => {
        const schema = new Schema("Test").load({
            booking: ConfigurationGenerator.fields.fieldDocument({ slot: dateRangeField("slot") }),
            dates: ConfigurationGenerator.fields.fieldMultiple(dateRangeField("date")),
        });

        const paths = Object.keys(formBlocks(schema));

        // A document gives its fields without their parts (FieldDocument.getDefinition), so a
        // range in a document has no part paths. The range itself is still never offered.
        expect(paths.filter((path) => path.startsWith("booking/"))).toEqual([]);
        // A list of ranges is no condition of its own, its parts match any entry
        expect(paths.filter((path) => path.startsWith("dates"))).toEqual(["dates/start", "dates/end", "dates/allDay"]);
    });

    it("builds a condition on a dateRange part", () => {
        const schema = new Schema("Test").load({ range: dateRangeField("range") });

        const built = new FilterFormSchema(schema).build({
            filters: [{ "range/start": { $gt: "2026-11-24T00:00:00.000Z" } }],
        } as unknown as IFilter);

        const condition = (built.values as unknown as { filters: Array<Record<string, { $gt: unknown }>> }).filters[0]["range/start"];
        expect(condition.$gt).toEqual(new Date("2026-11-24T00:00:00.000Z"));
    });

    it("offers the parts of a measure, never the measure itself", () => {
        const schema = new Schema("Test").load({ price: measureField("price") });

        const paths = Object.keys(formBlocks(schema));

        expect(paths).toEqual(expect.arrayContaining(["price/amount", "price/unit", "price/baseAmount"]));
        expect(paths).not.toContain("price");
    });

    it("keeps the condition of a list of measures next to the parts of its items", () => {
        const schema = new Schema("Test").load({ prices: listField("prices", measureField("price")) });

        const blocks = formBlocks(schema);

        expect(Object.keys(blocks.prices.fields)).toEqual(["$not", "$in"]);
        expect(Object.keys(blocks)).toEqual(expect.arrayContaining(["prices/amount", "prices/unit", "prices/baseAmount"]));
    });

    it("offers only start, end and all-day of a dateRange in a list of lists, and no condition for the lists", () => {
        const schema = new Schema("Test").load({ lists: listField("lists", listField("inner", dateRangeField("range"))) });

        const paths = Object.keys(formBlocks(schema));

        expect(paths.filter((path) => path.startsWith("lists"))).toEqual(["lists/start", "lists/end", "lists/allDay"]);
    });

    it("offers nothing below a keyValue, also in a list: a path there would address an entry key", () => {
        const schema = new Schema("Test").load({
            title: { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
            kv: keyValueField("kv", dateRangeField("range")),
            listOfKv: listField("listOfKv", keyValueField("entries", measureField("price"))),
        });

        const paths = Object.keys(formBlocks(schema));

        expect(paths.filter((path) => path.startsWith("kv"))).toEqual([]);
        expect(paths.filter((path) => path.startsWith("listOfKv/"))).toEqual([]);
        expect(paths).toContain("title");
    });
});

// A resolver serves the definition of a filter form. It takes out a field whose filter no client
// can fill, such as a reference no client can list the targets of.
describe("withoutFiltersOn", () => {

    /** A schema with a title, a range and a second field whose name starts like the range. */
    const schema = () => new Schema("Test").load({
        title: { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
        range: dateRangeField("range"),
        rangeNote: { ...ConfigurationGenerator.fields.fieldString(), name: "rangeNote" },
    });

    /** The paths a definition offers. */
    const offered = (definition: ISchema): Array<string> => Object.keys(definition.filters.items["fields"] as Record<string, unknown>);

    it("takes out the filter on the field, and leaves every other one", () => {
        const definition = new FilterFormSchema(schema()).getDefinition();
        expect(offered(definition)).toEqual(["title", "range/start", "range/end", "range/allDay", "rangeNote"]);

        expect(offered(withoutFiltersOn(definition, "title"))).toEqual(["range/start", "range/end", "range/allDay", "rangeNote"]);
    });

    it("takes out every path below the field, and no field whose name only starts the same", () => {
        const definition = new FilterFormSchema(schema()).getDefinition();

        expect(offered(withoutFiltersOn(definition, "range"))).toEqual(["title", "rangeNote"]);
    });

    it("leaves a definition without the field as it is", () => {
        const definition = new FilterFormSchema(schema()).getDefinition();

        // The definition is changed in place and handed back.
        expect(withoutFiltersOn(definition, "feature")).toBe(definition);
        expect(offered(definition)).toEqual(["title", "range/start", "range/end", "range/allDay", "rangeNote"]);
        // A definition may be empty: a schema that offers no filter form.
        expect(withoutFiltersOn({}, "feature")).toEqual({});
    });
});
