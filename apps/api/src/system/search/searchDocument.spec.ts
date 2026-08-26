import { buildIndexSchema, rewriteDateRangeFilters, DATE_TS_SUFFIX } from "./searchDocument.js";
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
