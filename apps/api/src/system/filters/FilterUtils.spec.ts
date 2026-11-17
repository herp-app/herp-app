import type { IField } from "../fields/Field.js";
import type { ISchema } from "../schemas/ISchema.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import { getFiltersForField } from "./FilterUtils.js";

describe("Filter Utils Tests", () => {


    it("should build an ISchema of a string field", async () => {
        const field = ConfigurationGenerator.fields.fieldString();
        const filter = getFiltersForField(field);

        expect(filter).toHaveProperty("$eq");
        expect(filter).toHaveProperty("$regex");
        expect(filter).toHaveProperty("$not");
        expect(filter).not.toHaveProperty("$exists");
    });

    it("should build an ISchema of a optional field with $exists", async () => {
        const field = ConfigurationGenerator.fields.fieldString();
        const filter = getFiltersForField({...field, optional: true});

        expect(filter).toHaveProperty("$exists");
    });


    it("should build an ISchema of a enumeration field", async () => {
        const field = ConfigurationGenerator.fields.fieldEnumeration();
        const filter = getFiltersForField(field);

        expect(filter).toHaveProperty("$eq");
        expect(filter).toHaveProperty("$in");
    });

    it("should build an ISchema of a form", async () => {
        const field = ConfigurationGenerator.fields.fieldEnumeration();
        const filter = getFiltersForField(field, "form");

        expect(filter).not.toHaveProperty("$eq");
        expect(filter).toHaveProperty("$in");
    });

    // ── Regression lock: the exact served filter-schema shape ───────────────
    // Guards the extraction of the operator tables into the shared
    // herp-types/filterOperators module: operator KEY ORDER, labels and names
    // per representative field type in BOTH modes must not change.

    /** `{ $op: label }` for every operator entry of a built field filter. */
    function labelsOf(filter: ISchema): Record<string, string | undefined> {
        return Object.fromEntries(Object.entries(filter).map(([key, field]) => [key, (field as IField).label]));
    }

    /** `{ $op: name }` for every operator entry of a built field filter. */
    function namesOf(filter: ISchema): Record<string, string | undefined> {
        return Object.fromEntries(Object.entries(filter).map(([key, field]) => [key, (field as IField).name]));
    }

    const representativeFields: Record<string, IField> = {
        string: ConfigurationGenerator.fields.fieldString(),
        number: ConfigurationGenerator.fields.fieldNumber(),
        boolean: ConfigurationGenerator.fields.fieldBoolean(),
        date: { ...ConfigurationGenerator.fields.fieldString(), fieldType: "date" },
        enumeration: ConfigurationGenerator.fields.fieldEnumeration(),
        reference: ConfigurationGenerator.fields.fieldReference({ type: "Content__system__users" }),
    };

    it("filter mode: every field type serves the full operator set in the exact prior key order", () => {
        for (const field of Object.values(representativeFields)) {
            const filter = getFiltersForField(field);
            expect(Object.keys(filter)).toEqual(
                ["$not", "$eq", "$ne", "$in", "$regex", "$options", "$gt", "$gte", "$lt", "$lte"]);
            // $not nests the same set once, without another $not.
            expect(Object.keys((filter.$not as IField & { fields: ISchema }).fields)).toEqual(
                ["$eq", "$ne", "$in", "$regex", "$options", "$gt", "$gte", "$lt", "$lte"]);
        }
    });

    it("filter mode: an optional field additionally serves $exists (last)", () => {
        const filter = getFiltersForField({ ...representativeFields.string, optional: true });
        expect(Object.keys(filter)).toEqual(
            ["$not", "$eq", "$ne", "$in", "$regex", "$options", "$gt", "$gte", "$lt", "$lte", "$exists"]);
    });

    it("form mode: operator sets per field type stay exactly the prior ones", () => {
        const expectedKeysPerType: Record<string, string[]> = {
            string: ["$not", "$eq", "$regex"],
            number: ["$not", "$eq", "$gt", "$gte", "$lt", "$lte"],
            boolean: ["$not", "$eq", "$ne"],
            date: ["$not", "$gt", "$lt"],
            enumeration: ["$not", "$in"],
            reference: ["$not", "$eq", "$in"],
        };
        for (const [type, field] of Object.entries(representativeFields)) {
            expect(Object.keys(getFiltersForField(field, "form"))).toEqual(expectedKeysPerType[type]);
        }
        // $exists joins only for optional fields — with defaultValue true in form mode.
        const optional = getFiltersForField({ ...representativeFields.string, optional: true }, "form");
        expect(Object.keys(optional)).toEqual(["$not", "$eq", "$regex", "$exists"]);
        expect((optional.$exists as IField).defaultValue).toBe(true);
    });

    it("keeps the exact prior operator labels and names", () => {
        const filter = getFiltersForField({ ...representativeFields.string, optional: true });
        expect(labelsOf(filter)).toEqual({
            $not: "Not",
            $eq: "equal",
            $ne: "not equal",
            $in: "one of",
            $regex: "contains",
            $options: "Regex options",
            $gt: "greater than",
            $gte: "greater than or equal",
            $lt: "lower than",
            $lte: "lower than or equal",
            $exists: "exists",
        });
        expect(namesOf(filter)).toEqual({
            $not: "not",
            $eq: "equal",
            $ne: "notEqual",
            $in: "in",
            $regex: "regex",
            $options: "options",
            $gt: "gt",
            $gte: "gte",
            $lt: "lt",
            $lte: "lte",
            $exists: "exists",
        });
    });

    it("$options is filter-mode only and $exists/$options keep their value field types", () => {
        const formFilter = getFiltersForField({ ...representativeFields.string, optional: true }, "form");
        expect(formFilter).not.toHaveProperty("$options");
        const filter = getFiltersForField({ ...representativeFields.string, optional: true });
        expect((filter.$options as IField).fieldType).toBe("string");
        expect((filter.$exists as IField).fieldType).toBe("boolean");
        // Value operators keep the source field's type; $in wraps it in a multiple.
        expect((filter.$eq as IField).fieldType).toBe("string");
        expect((filter.$in as IField).fieldType).toBe("multiple");
    });

    it("types $eq / $ne / $in of a FieldMultiple by the items field, not the multiple wrapper", () => {
        // Regression: the single-value operators used to inherit the outer
        // `multiple` fieldType, so the adapter never converted a hid value to an
        // ObjectId — which broke asset/reference "used in" lookups for
        // FieldMultiple(items: reference/asset).
        const items = ConfigurationGenerator.fields.fieldReference({ type: "Content__system__assets" });
        const filter = getFiltersForField(ConfigurationGenerator.fields.fieldMultiple(items));

        expect((filter.$eq as { fieldType?: string }).fieldType).toBe("reference");
        expect((filter.$ne as { fieldType?: string }).fieldType).toBe("reference");
        expect((filter.$in as { items?: { fieldType?: string } }).items?.fieldType).toBe("reference");
    });

});
