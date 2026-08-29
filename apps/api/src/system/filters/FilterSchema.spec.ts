import { Query } from "mingo";
import { buildStartsWithRegex } from "herp-types";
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

    it("accepts the builder's anchored starts-with $regex on a string field, untouched and alongside a reference condition", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            owner: {
                ...ConfigurationGenerator.fields.fieldReference({ type: "Content__system__users" }),
                name: "owner", label: "Owner", optional: true,
            },
        });

        const filterSchema = new FilterSchema(schema);
        const ownerHid = "Content__system__users.60225da27a5b7d4bff0bf500";

        // The filter builder's virtual "starts with" operator stores the
        // portable anchored `{ $regex: "^<escaped literal>" }` — no
        // $startsWith ever reaches the wire. "filter"-mode validation must
        // pass the pattern through VERBATIM (escaping of metacharacters like
        // "." and "(" included) and must not disturb sibling conditions:
        // the reference $eq stays the plain hid string at schema level (the
        // adapter's hid→ObjectId rewrite keys off fieldType "reference" and
        // never off a $regex on a string field).
        const flat = { fields: {
            title: { $regex: buildStartsWithRegex("a.b(c)") },
            owner: { $eq: ownerHid },
        } };
        const built = filterSchema.build(flat as unknown as IFilter).cloneValues();
        expect(built.fields.title).toEqual({ $regex: "^a\\.b\\(c\\)" });
        expect(built.fields.owner).toEqual({ $eq: ownerHid });
        expect(typeof (built.fields.owner as { $eq: unknown }).$eq).toBe("string");

        // Starts-with semantics on the mingo-backed in-memory lists: literal
        // prefix match, anchored — no substring or wildcard interpretation.
        const docs = [{ title: "a.b(c) print" }, { title: "aXb(c) print" }, { title: "x a.b(c)" }];
        expect(new Query({ title: built.fields.title }).find(docs).count()).toBe(1);
    });


    describe("dynamic values paths", () => {

        const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

        const schemaWithValues = () => new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            product: {
                _hid: "Field__reference.60225da27a5b7d4bff0bf301",
                type: "field", bundle: BUNDLE, name: "product", label: "Product",
                fieldType: "reference", optional: true,
                reference: { type: "Content__masterdata__product" },
            },
            variationValues: {
                _hid: "Field__dynamicDocumentValues.60225da27a5b7d4bff0bf302",
                type: "field", bundle: BUNDLE, name: "variationValues", label: "Variation",
                fieldType: "dynamicDocumentValues", optional: true,
                schemaSource: { referenceField: "product", schemaField: "variationAttributes" },
            },
        } as unknown as Parameters<Schema["load"]>[0]);

        it("accepts conditions on runtime-schema sub-paths and passes values through untouched", () => {
            const filterSchema = new FilterSchema(schemaWithValues());
            const assetHid = "Content__system__assets.60225da27a5b7d4bff0bf400";

            const built = filterSchema.build({ fields: {
                "variationValues.color": { $eq: "lila" },
                // Hids inside dynamic values are stored as PLAIN STRINGS — the
                // condition value must stay one (no ObjectId conversion).
                "variationValues.printFile": { $eq: assetHid },
            } as unknown as IFilter["fields"] }).cloneValues();

            expect(built.fields["variationValues.color"]).toEqual({ $eq: "lila" });
            expect(built.fields["variationValues.printFile"]).toEqual({ $eq: assetHid });
            expect(typeof (built.fields["variationValues.printFile"] as { $eq: unknown }).$eq).toBe("string");

            // Query semantics on the flat stored shape, group arrays included.
            expect(new Query(built.fields).test({ variationValues: { color: "lila", printFile: assetHid } })).toBe(true);
            expect(new Query(built.fields).test({ variationValues: { color: "navy", printFile: assetHid } })).toBe(false);
        });

        it("matches repeatable-group members through the array", () => {
            const filterSchema = new FilterSchema(schemaWithValues());
            const built = filterSchema.build({ fields: {
                "variationValues.printJobs.placement": { $eq: "front" },
            } as unknown as IFilter["fields"] }).cloneValues();

            expect(new Query(built.fields).test({
                variationValues: { printJobs: [{ placement: "back" }, { placement: "front" }] },
            })).toBe(true);
            expect(new Query(built.fields).test({
                variationValues: { printJobs: [{ placement: "back" }] },
            })).toBe(false);
        });

        it("accepts dynamic paths inside logical branches", () => {
            const filterSchema = new FilterSchema(schemaWithValues());

            expect(() => filterSchema.build({ fields: {
                $or: [
                    { "variationValues.color": { $eq: "lila" } },
                    { title: { $eq: "Sign" } },
                ],
            } as unknown as IFilter["fields"] })).not.toThrow();
        });

        it("keeps stripping unknown paths outside a values prefix", () => {
            // Non-strict build semantics: unknown fields are dropped, never
            // built into the query — only paths BELOW a values field register.
            const filterSchema = new FilterSchema(schemaWithValues());

            const built = filterSchema.build({ fields: {
                "somethingElse.color": { $eq: "lila" },
                "variationValues.color": { $eq: "lila" },
            } as unknown as IFilter["fields"] }).cloneValues();

            expect(built.fields).not.toHaveProperty(["somethingElse.color"]);
            expect(built.fields).toHaveProperty(["variationValues.color"]);
        });
    });

});