import { buildIndexSchema, excludedPaths, indexNameFor, parseContentHid, searchTypeFor } from "./searchDocument.js";

describe("searchDocument helpers", () => {
    describe("naming", () => {
        it("builds index name and type", () => {
            expect(indexNameFor("system", "products")).toBe("content__system__products");
            expect(searchTypeFor("system", "products")).toBe("system__products");
        });
    });

    describe("parseContentHid", () => {
        it("parses bundle and entity from a content hid", () => {
            expect(parseContentHid("Content__system__products.507f1f77bcf86cd799439011"))
                .toEqual({ bundle: "system", entity: "products" });
        });
        it("returns undefined for non-content hids", () => {
            expect(parseContentHid("Entity__system.507f1f77bcf86cd799439011")).toBeUndefined();
            expect(parseContentHid("Content__system")).toBeUndefined();
        });
    });

    describe("excludedPaths", () => {
        it("excludes audit references by default", () => {
            expect(excludedPaths(undefined)).toEqual(["createdBy", "updatedBy"]);
        });
        it("adds indexed:false paths and de-duplicates", () => {
            expect(excludedPaths({
                enabled: true,
                fields: [
                    { path: "secret", indexed: false },
                    { path: "createdBy", indexed: false },
                    { path: "title", searchable: true },
                ],
            })).toEqual(["createdBy", "updatedBy", "secret"]);
        });
    });

    describe("buildIndexSchema", () => {
        it("defaults to all-searchable and meta-only filterable when no fields configured", () => {
            expect(buildIndexSchema(undefined)).toEqual({
                searchableAttributes: ["*"],
                filterableAttributes: ["_hid", "_type", "_tenant", "tenant"],
                sortableAttributes: [],
                exactAttributes: [],
            });
        });

        it("derives attributes from per-path field config", () => {
            const schema = buildIndexSchema({
                enabled: true,
                fields: [
                    { path: "name", searchable: true },
                    { path: "customer.name", searchable: true, filterable: true },
                    { path: "status", filterable: true, sortable: true },
                    { path: "orderNumber", as: "exact" },
                    { path: "secret", indexed: false },
                    { path: "internalOnly", filterable: false },
                ],
            });
            expect(schema.exactAttributes).toEqual(["orderNumber"]);
            expect(schema.searchableAttributes).toEqual(["name", "customer.name"]);
            // filterable defaults true for listed paths (opt-out); only `internalOnly`
            // (filterable:false) and `secret` (indexed:false) are excluded.
            expect(schema.filterableAttributes).toEqual(["_hid", "_type", "_tenant", "tenant", "name", "customer.name", "status", "orderNumber"]);
            expect(schema.sortableAttributes).toEqual(["status"]);
        });

        it("excludes indexed:false paths from filterable and sortable", () => {
            const schema = buildIndexSchema({
                enabled: true,
                fields: [{ path: "secret", indexed: false, filterable: true, sortable: true }],
            });
            expect(schema.filterableAttributes).not.toContain("secret");
            expect(schema.sortableAttributes).not.toContain("secret");
        });
    });
});
