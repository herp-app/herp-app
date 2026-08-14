import { Query } from "mingo";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import Schema from "../schemas/Schema.js";
import FilterSchema from "./FilterSchema.js";
import type { IFilter } from "./Filter.js";

describe("Testing FilterSchema", () => {

    it("get a filter schema out of a schema", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterSchema(schema);
        expect(filterSchema.name).toEqual("FilterTest");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("title");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("enum");
        expect(filterSchema.getDefinition()["fields"]["fields"]["enum"].fields).toHaveProperty("$eq");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("bol");
        expect(() => {
            filterSchema.build({fields: {
                title: {$eq: "Test"},
                enum: {$in: ["one"]},
                bol: {$eq: true},
            }});
        }).not.toThrow();
    });

    it("offers the synthetic _hid identity filter ($eq/$in)", async () => {
        const schema = new Schema("Content__sales__orders").load({
            title: ConfigurationGenerator.fields.fieldString(),
        });

        const filterSchema = new FilterSchema(schema);
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("_hid");

        const built = filterSchema.build({ fields: {
            _hid: { $in: ["Content__sales__orders.000000000000000000000001"] },
        } });
        expect(built.values.fields._hid).toEqual({
            $in: ["Content__sales__orders.000000000000000000000001"],
        });
    });

    it("get a filter schema out of a schema with $not", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterSchema(schema);

        expect(filterSchema.name).toEqual("FilterTest");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("title");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("enum");
        expect(filterSchema.getDefinition()["fields"]["fields"]["enum"].fields).toHaveProperty("$eq");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("bol");
        let filterToBuild = {fields: {
            title: {$not: {$eq: "Test"}},
            enum: {$in: ["one"]},
            bol: {$eq: true},
        }};

        expect(() => {
            filterSchema.build(filterToBuild);
        }).not.toThrow();
        expect(filterSchema.build(filterToBuild).cloneValues()).toEqual(filterToBuild);
    });

    it("preserves flat and nested $or / $and logical operators", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterSchema(schema);

        // flat $or — the case that previously got stripped and matched everything
        const orFilter = { fields: { $or: [
            { title: { $eq: "A" } },
            { bol: { $eq: true } },
        ] } };
        expect(() => filterSchema.build(orFilter as IFilter)).not.toThrow();
        expect(filterSchema.build(orFilter as IFilter).cloneValues()).toEqual(orFilter);

        // nested $or → $and
        const nested = { fields: { $or: [
            { $and: [
                { title: { $eq: "A" } },
                { enum: { $in: ["one"] } },
            ] },
            { bol: { $eq: true } },
        ] } };
        expect(() => filterSchema.build(nested as IFilter)).not.toThrow();
        expect(filterSchema.build(nested as IFilter).cloneValues()).toEqual(nested);
    });

    it("preserves the portable $regex + $options pair (case-insensitive search on mingo-backed lists)", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
        });

        const filterSchema = new FilterSchema(schema);

        // The reference widget's server-side search sends `$regex` with an
        // `$options` companion (portable case-insensitivity — inline `(?i)`
        // flags break the JS RegExp of mingo-backed lists). `$options` must
        // NOT be stripped by Schema.build, otherwise the search silently
        // turns case-sensitive. (The $or-merged search shape is covered by
        // the logical-operators round-trip above + the widget's own spec.)
        const flat = { fields: { title: { $regex: "ord", $options: "i" } } };
        const built = filterSchema.build(flat).cloneValues();
        expect(built).toEqual(flat);

        // The built filter must run on the in-memory (mingo) list endpoints
        // (/bundles, /entities) and match case-insensitively there.
        const docs = [{ title: "Orders" }, { title: "Articles" }];
        expect(new Query(built.fields).find(docs).count()).toBe(1);
        expect(new Query(built.fields).find([{ title: "unrelated" }]).count()).toBe(0);
    });


});