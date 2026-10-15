import { addCompactCompanions, buildIndexSchema, compactValue, rewriteDateRangeFilters, COMPACT_SUFFIX, DATE_TS_SUFFIX } from "./searchDocument.js";
import type { IFilter } from "herp-types";

describe("date range companions", () => {

    it("adds numeric companions to the index schema for date paths", () => {
        const schema = buildIndexSchema({
            enabled: true,
            fields: [{ path: "deliveryDate", sortable: true }],
        } as never, ["deliveryDate"]);
        expect(schema.filterableAttributes).toContain("deliveryDate" + DATE_TS_SUFFIX);
        expect(schema.sortableAttributes).toContain("deliveryDate" + DATE_TS_SUFFIX);
    });

    it("rewrites range operators onto the companion with epoch values, keeps equality", () => {
        const filter = {
            fields: {
                deliveryDate: { $gt: "2026-08-01", $eq: "2026-08-21" },
                title: { $eq: "x" },
            },
        } as unknown as IFilter;

        const rewritten = rewriteDateRangeFilters(filter, ["deliveryDate"]);
        const fields = rewritten?.fields as Record<string, Record<string, unknown>>;
        expect(fields["deliveryDate" + DATE_TS_SUFFIX]).toEqual({ $gt: Date.parse("2026-08-01T00:00:00Z") });
        expect(fields.deliveryDate).toEqual({ $eq: "2026-08-21" });
        expect(fields.title).toEqual({ $eq: "x" });
    });

    it("recurses through logical branches and leaves non-date paths alone", () => {
        const filter = {
            fields: { $or: [{ deliveryDate: { $lt: "2026-01-01" } }, { qty: { $gt: 5 } }] },
        } as unknown as IFilter;

        const rewritten = rewriteDateRangeFilters(filter, ["deliveryDate"]);
        const branches = (rewritten?.fields as Record<string, Array<Record<string, unknown>>>).$or;
        expect(branches[0]["deliveryDate" + DATE_TS_SUFFIX]).toEqual({ $lt: Date.parse("2026-01-01T00:00:00Z") });
        expect(branches[0].deliveryDate).toBeUndefined();
        expect(branches[1].qty).toEqual({ $gt: 5 });
    });
});

describe("compact companions for exact attributes", () => {
    const search = {
        enabled: true,
        fields: [
            { path: "sku", as: "exact" },
            { path: "supplier.sku", as: "exact" },
            { path: "aliases", as: "exact" },
            { path: "legacySku", as: "exact", indexed: false },
            { path: "title" },
        ],
    } as never;

    it("compacts a value to lowercase alphanumerics", () => {
        expect(compactValue("A-57-00959")).toBe("a5700959");
        expect(compactValue(" AB 12/3.4 ")).toBe("ab1234");
        expect(compactValue(2619044)).toBe("2619044");
        expect(compactValue("Ärmel-Ø")).toBe("ärmelø");
        expect(compactValue("---")).toBeUndefined();
        expect(compactValue(null)).toBeUndefined();
        expect(compactValue({ nested: true })).toBeUndefined();
    });

    it("writes a compact twin for scalar, array and nested exact attributes", () => {
        const doc = {
            _hid: "Content__foo__bar.1",
            _type: "foo__bar",
            sku: "A-57-00959",
            supplier: { sku: "SUP/0042", name: "Acme" },
            aliases: ["X-1", "y_2", { not: "scalar" }],
            legacySku: "OLD-1",
            title: "Some Title",
        };
        addCompactCompanions(doc, search);
        expect(doc).toMatchObject({
            sku: "A-57-00959",
            ["sku" + COMPACT_SUFFIX]: "a5700959",
            supplier: { sku: "SUP/0042", ["sku" + COMPACT_SUFFIX]: "sup0042", name: "Acme" },
            ["aliases" + COMPACT_SUFFIX]: ["x1", "y2"],
        });
        // Opted-out and non-exact paths get no twin.
        expect(doc).not.toHaveProperty("legacySku" + COMPACT_SUFFIX);
        expect(doc).not.toHaveProperty("title" + COMPACT_SUFFIX);
    });

    it("skips exact attributes without a compactable value", () => {
        const doc = { _hid: "Content__foo__bar.2", _type: "foo__bar", sku: null, aliases: [] };
        addCompactCompanions(doc, search);
        expect(doc).not.toHaveProperty("sku" + COMPACT_SUFFIX);
        expect(doc).not.toHaveProperty("aliases" + COMPACT_SUFFIX);
    });

    it("declares the twins exact in the index schema, never filterable or sortable", () => {
        const schema = buildIndexSchema({
            enabled: true,
            fields: [
                { path: "sku", as: "exact", sortable: true },
                { path: "skuCustomer", as: "exact", filterable: true },
                { path: "legacySku", as: "exact", indexed: false },
            ],
        } as never);
        expect(schema.exactAttributes).toEqual(["sku", "skuCustomer", "sku" + COMPACT_SUFFIX, "skuCustomer" + COMPACT_SUFFIX]);
        expect(schema.exactAttributes).not.toContain("legacySku" + COMPACT_SUFFIX);
        expect(schema.filterableAttributes).not.toContain("sku" + COMPACT_SUFFIX);
        expect(schema.filterableAttributes).not.toContain("skuCustomer" + COMPACT_SUFFIX);
        expect(schema.sortableAttributes).toEqual(["sku"]);
        // Everything is searchable — the twins included.
        expect(schema.searchableAttributes).toEqual(["*"]);
    });

    it("adds the twin to an explicit searchable list only when its original is in it", () => {
        const schema = buildIndexSchema({
            enabled: true,
            fields: [
                { path: "sku", as: "exact", searchable: true },
                { path: "skuCustomer", as: "exact" },
                { path: "title", searchable: true },
            ],
        } as never);
        expect(schema.searchableAttributes).toEqual(["sku", "title", "sku" + COMPACT_SUFFIX]);
    });
});

describe("owner attribute", () => {

    it("keeps the creator filterable on every index, so an own grant can narrow a search", () => {
        expect(buildIndexSchema(undefined).filterableAttributes).toEqual(expect.arrayContaining(["_hid", "tenant", "createdBy"]));
        expect(buildIndexSchema({ enabled: true, fields: [{ path: "createdBy", indexed: false }] } as never).filterableAttributes).toContain("createdBy");
    });
});
