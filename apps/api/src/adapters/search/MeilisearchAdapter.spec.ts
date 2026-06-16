import { buildMeiliFilter, UnsupportedSearchFilterError } from "./MeilisearchAdapter.js";
import type { IFilter } from "herp-types";

const f = (fields: any): IFilter => ({ fields } as IFilter);

describe("buildMeiliFilter", () => {
    it("returns undefined for empty / absent filters", () => {
        expect(buildMeiliFilter(undefined)).toBeUndefined();
        expect(buildMeiliFilter(f({}))).toBeUndefined();
    });

    it("translates equality with proper value formatting", () => {
        expect(buildMeiliFilter(f({ status: { $eq: "open" } }))).toBe('status = "open"');
        expect(buildMeiliFilter(f({ total: { $eq: 100 } }))).toBe("total = 100");
        expect(buildMeiliFilter(f({ active: { $eq: true } }))).toBe("active = true");
        expect(buildMeiliFilter(f({ archivedAt: { $eq: null } }))).toBe("archivedAt IS NULL");
    });

    it("translates inequality including null", () => {
        expect(buildMeiliFilter(f({ status: { $ne: "open" } }))).toBe('status != "open"');
        expect(buildMeiliFilter(f({ archivedAt: { $ne: null } }))).toBe("archivedAt IS NOT NULL");
    });

    it("translates membership and comparisons", () => {
        expect(buildMeiliFilter(f({ _tenant: { $in: ["t1", "t2"] } }))).toBe('_tenant IN ["t1", "t2"]');
        expect(buildMeiliFilter(f({ total: { $gt: 80 } }))).toBe("total > 80");
        expect(buildMeiliFilter(f({ total: { $gte: 80 } }))).toBe("total >= 80");
        expect(buildMeiliFilter(f({ total: { $lt: 80 } }))).toBe("total < 80");
        expect(buildMeiliFilter(f({ total: { $lte: 80 } }))).toBe("total <= 80");
    });

    it("translates existence", () => {
        expect(buildMeiliFilter(f({ note: { $exists: true } }))).toBe("note EXISTS");
        expect(buildMeiliFilter(f({ note: { $exists: false } }))).toBe("note NOT EXISTS");
    });

    it("ANDs multiple operators on one field and multiple fields", () => {
        expect(buildMeiliFilter(f({ total: { $gte: 10, $lte: 100 } }))).toBe("(total >= 10 AND total <= 100)");
        expect(buildMeiliFilter(f({ status: { $eq: "open" }, total: { $gt: 50 } }))).toBe('status = "open" AND total > 50');
    });

    it("supports nested field paths from inlined references", () => {
        expect(buildMeiliFilter(f({ "customer.city": { $eq: "Berlin" } }))).toBe('customer.city = "Berlin"');
    });

    it("translates $and / $or / $nor", () => {
        expect(buildMeiliFilter(f({ $or: [{ status: { $eq: "open" } }, { status: { $eq: "pending" } }] })))
            .toBe('(status = "open" OR status = "pending")');
        expect(buildMeiliFilter(f({ $and: [{ total: { $gt: 10 } }, { total: { $lt: 100 } }] })))
            .toBe("(total > 10 AND total < 100)");
        expect(buildMeiliFilter(f({ $nor: [{ status: { $eq: "closed" } }] })))
            .toBe('NOT (status = "closed")');
    });

    it("translates $not", () => {
        expect(buildMeiliFilter(f({ status: { $not: { $eq: "closed" } } }))).toBe('NOT (status = "closed")');
    });

    it("treats a bare value as equality", () => {
        expect(buildMeiliFilter(f({ status: "open" }))).toBe('status = "open"');
    });

    it("ignores $text (handled as free-text upstream)", () => {
        expect(buildMeiliFilter(f({ $text: { $search: "acme" }, status: { $eq: "open" } })))
            .toBe('status = "open"');
        expect(buildMeiliFilter(f({ $text: { $search: "acme" } }))).toBeUndefined();
    });

    it("throws a typed error for $regex", () => {
        expect(() => buildMeiliFilter(f({ name: { $regex: "^a" } }))).toThrow(UnsupportedSearchFilterError);
    });

    it("throws a typed error for unknown operators", () => {
        expect(() => buildMeiliFilter(f({ total: { $mod: 3 } }))).toThrow(UnsupportedSearchFilterError);
    });

    it("throws for unsupported value types", () => {
        expect(() => buildMeiliFilter(f({ tags: { $eq: { nested: 1 } } }))).toThrow(UnsupportedSearchFilterError);
    });
});
