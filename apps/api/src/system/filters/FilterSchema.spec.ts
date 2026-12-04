import { jest } from "@jest/globals";
import { Query } from "mingo";
import { buildStartsWithRegex } from "herp-types";
import _ from "lodash";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import Schema from "../schemas/Schema.js";
import FilterSchema from "./FilterSchema.js";
import type { IFilter } from "./Filter.js";

/**
 * @file Tests of FilterSchema: the filter schema derived from a content schema, building filters
 * with `$not`, nested `$or` / `$and`, `$regex` + `$options`, the `_hid` identity, empty `$in`
 * sets and dynamic values paths, which paths a filter accepts, conditions on a referenceMultiple
 * and on lists of them (any content type when none is listed), and running built filters on mingo
 * like the in-memory lists do. The parts of a dateRange are filter paths: a range condition on
 * `<field>.start` builds dates, and the window condition (start before the window end, seriesEnd
 * after the window start or missing) keeps its `$exists: false`.
 */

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

    // A `multiple` builds `[]` to nothing, so an empty `$in` used to vanish from the built filter
    // (and an `$or` branch holding it with it): an empty set matched every record. It matches
    // nothing — as in Mongo and mingo — so the build keeps that meaning.
    it("keeps the meaning of an empty $in: it matches nothing, a branch of it falls out of $or, NOT of it holds", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
        });
        const filterSchema = new FilterSchema(schema);
        const build = (fields: Record<string, unknown>) => filterSchema.build({ fields } as IFilter).cloneValues().fields;
        const docs = [{ title: "A", enum: "one" }, { title: "B", enum: "two" }];
        const matches = (fields: Record<string, unknown>) => new Query(build(fields)).find(docs).count();

        // Nothing: on its own, next to another condition, inside $and, as the only $or branch.
        expect(build({ enum: { $in: [] } })).toEqual({ enum: { $in: [] } });
        expect(build({ title: { $eq: "A" }, enum: { $in: [] } })).toEqual({ enum: { $in: [] } });
        expect(build({ $and: [{ title: { $eq: "A" } }, { enum: { $in: [] } }] })).toEqual({ enum: { $in: [] } });
        expect(build({ $or: [{ enum: { $in: [] } }] })).toEqual({ enum: { $in: [] } });
        expect(matches({ $and: [{ title: { $eq: "A" } }, { enum: { $in: [] } }] })).toBe(0);

        // A branch matching nothing leaves the others; NOT of the empty set holds for every record.
        expect(build({ $or: [{ enum: { $in: [] } }, { title: { $eq: "B" } }] })).toEqual({ $or: [{ title: { $eq: "B" } }] });
        expect(build({ title: { $not: { $in: [] } }, enum: { $eq: "one" } })).toEqual({ enum: { $eq: "one" } });
        expect(matches({ title: { $not: { $in: [] } } })).toBe(2);

        // Filled sets and keys the schema does not know (dropped by the build) are left alone.
        expect(build({ enum: { $in: ["one"] } })).toEqual({ enum: { $in: ["one"] } });
        expect(build({ unknownKey: { $in: [] }, enum: { $eq: "one" } })).toEqual({ enum: { $eq: "one" } });
    });

    // The in-memory config lists run `cloneValues()` on mingo. It drops the filter's own `_hid`
    // and used to drop every `_hid` CONDITION with it, so a condition on the record identity —
    // an empty set included — matched every config record.
    it("keeps conditions on the _hid identity in cloneValues, so the in-memory lists apply them", async () => {
        // jest's host structuredClone hands out objects of another realm, which deepOmit does not
        // descend into; production clones within one realm, as this stand-in does.
        jest.spyOn(globalThis, "structuredClone").mockImplementation((value) => _.cloneDeep(value));
        try {
            const schema = new Schema("Content__sales__orders").load({
                title: ConfigurationGenerator.fields.fieldString(),
            });
            const filterSchema = new FilterSchema(schema);
            const one = "Content__sales__orders.000000000000000000000001";
            const docs = [{ _hid: one, title: "A" }, { _hid: "Content__sales__orders.000000000000000000000002", title: "B" }];
            const clone = (fields: Record<string, unknown>) => filterSchema.build({ fields } as IFilter).cloneValues();
            const titles = (fields: Record<string, unknown>) =>
                new Query(clone(fields).fields).find<{ title: string }>(docs).all().map((doc) => doc.title);

            expect(clone({ _hid: { $in: [one] } })).toEqual({ fields: { _hid: { $in: [one] } } });
            expect(titles({ _hid: { $in: [one] } })).toEqual(["A"]);
            expect(titles({ $or: [{ _hid: { $eq: one } }, { title: { $eq: "B" } }] })).toEqual(["A", "B"]);
            expect(titles({ $or: [{ _hid: { $eq: one } }] })).toEqual(["A"]);
            expect(titles({ _hid: { $in: [] } })).toEqual([]);
        } finally {
            jest.restoreAllMocks();
        }
    });


    // A referenceMultiple naming no type takes any content record, and a list of them (the shape of
    // a generic "links" field) is filtered by its items. The build keeps hid strings; the storage
    // adapter compares them with the stored `_objectId`, the in-memory lists with the stored hids.
    it("builds conditions on a referenceMultiple and on a list of them, naming no type, for mingo too", async () => {
        jest.spyOn(globalThis, "structuredClone").mockImplementation((value) => _.cloneDeep(value));
        try {
            const bundle = "Bundle.60225c7f7b6d3248e45a5f00";
            const anyRecord = { type: "field" as const, bundle, fieldType: "referenceMultiple" as const, name: "link", label: "Link", optional: true };
            const schema = new Schema("Content__mail__mails").load({
                link: anyRecord,
                links: { ...ConfigurationGenerator.fields.fieldMultiple(anyRecord), optional: true },
                customerOnly: { ...anyRecord, references: [{ type: "Content__crm__customers" }] },
            });
            const filterSchema = new FilterSchema(schema);
            const customer = "Content__crm__customers.000000000000000000000001";
            const order = "Content__sales__orders.000000000000000000000002";
            const fields = (built: Record<string, unknown>) => filterSchema.build({ fields: built } as IFilter).cloneValues().fields;

            expect(fields({ links: { $eq: customer }, link: { $in: [order] } })).toEqual({ links: { $eq: customer }, link: { $in: [order] } });
            expect(fields({ links: { $not: { $in: [customer, order] } }, link: { $exists: true } }))
                .toEqual({ links: { $not: { $in: [customer, order] } }, link: { $exists: true } });
            expect(fields({ $or: [{ links: { $ne: order } }, { customerOnly: { $eq: customer } }] }))
                .toEqual({ $or: [{ links: { $ne: order } }, { customerOnly: { $eq: customer } }] });
            // A field naming types still refuses the others.
            expect(() => fields({ customerOnly: { $eq: order } })).toThrow();

            const docs = [
                { _hid: "Content__mail__mails.000000000000000000000011", title: "A", links: [customer, order] },
                { _hid: "Content__mail__mails.000000000000000000000012", title: "B", links: [order] },
                { _hid: "Content__mail__mails.000000000000000000000013", title: "C" },
            ];
            const titles = (built: Record<string, unknown>) => new Query(fields(built)).find<{ title: string }>(docs).all().map((doc) => doc.title);
            expect(titles({ links: { $eq: customer } })).toEqual(["A"]);
            expect(titles({ links: { $in: [customer, order] } })).toEqual(["A", "B"]);
            expect(titles({ links: { $ne: customer } })).toEqual(["B", "C"]);
        } finally {
            jest.restoreAllMocks();
        }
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

        it("tells the paths it accepts from those it would drop", () => {
            const filterSchema = new FilterSchema(schemaWithValues());

            expect(filterSchema.isKnownPath("title")).toBe(true);
            expect(filterSchema.isKnownPath("_hid")).toBe(true);
            expect(filterSchema.isKnownPath("variationValues.color")).toBe(true);
            expect(filterSchema.isKnownPath("titel")).toBe(false);
            expect(filterSchema.isKnownPath("somethingElse.color")).toBe(false);
            expect(filterSchema.isKnownPath("variationValues")).toBe(true);
        });
    });


    describe("the parts of a dateRange", () => {
        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            range: {
                _hid: "Field__dateRange.6b06c55c86fc6e5d1745b3b0",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "field",
                fieldType: "dateRange",
                name: "range",
                label: "Range",
                optional: true,
                index: true,
            },
        });
        const windowStart = "2026-11-01T00:00:00.000Z";
        const windowEnd = "2026-12-01T00:00:00.000Z";

        it("registers start, end and seriesEnd as filter paths", () => {
            const filterSchema = new FilterSchema(schema);
            for (const part of ["range.start", "range.end", "range.seriesEnd", "range.allDay"]) {
                expect(filterSchema.isKnownPath(part)).toBe(true);
            }
        });

        it("builds a range condition on start with dates", () => {
            const built = new FilterSchema(schema).build({ fields: {
                "range.start": { $gte: windowStart, $lt: windowEnd },
            } } as unknown as IFilter).cloneValues();

            expect(built.fields["range.start"]).toEqual({ $gte: new Date(windowStart), $lt: new Date(windowEnd) });
        });

        it("builds the window condition and keeps the missing seriesEnd", () => {
            const window = { $and: [{
                "range.start": { $lt: windowEnd },
                $or: [
                    { "range.seriesEnd": { $gt: windowStart } },
                    { "range.seriesEnd": { $exists: false } },
                ],
            }] };

            const filter = new FilterSchema(schema).build({ fields: window } as unknown as IFilter);
            const built = filter.cloneValues();

            expect(built.fields).toEqual({ $and: [{
                "range.start": { $lt: new Date(windowEnd) },
                $or: [
                    { "range.seriesEnd": { $gt: new Date(windowStart) } },
                    { "range.seriesEnd": { $exists: false } },
                ],
            }] });

            // Run on records: one in the window, one before, one after, one without a series end. mingo
            // reads the built values, a structuredClone in jest gives dates of another realm.
            const record = (title: string, start: string, seriesEnd?: string) => ({
                title,
                range: { start: new Date(start), ...seriesEnd ? { seriesEnd: new Date(seriesEnd) } : {} },
            });
            const records = [
                record("inside", "2026-10-30T10:00:00.000Z", "2026-11-02T10:00:00.000Z"),
                record("before", "2026-10-01T10:00:00.000Z", "2026-11-01T00:00:00.000Z"),
                record("after", "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z"),
                record("open", "2026-01-01T00:00:00.000Z"),
            ];
            const found = new Query(filter.values.fields as Record<string, unknown>).find(records).all().map((match) => (match as { title: string }).title);
            expect(found).toEqual(["inside", "open"]);
        });
    });
});
