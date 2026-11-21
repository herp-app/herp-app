import { buildQueryParameters, matchesFreeText, normalizePopulateLevel } from "./QueryUtils.js";

/**
 * @file Specs for the shared list-query helpers: buildQueryParameters turns a route's raw
 * querystring into the parameters the resolvers read, under the names they read them,
 * normalizePopulateLevel turns a requested populate level into a depth a resolver can use, and
 * matchesFreeText matches the free-text `q` on in-memory config lists.
 */

describe("Test buildQueryParameters", () => {

    it("should build query params without input", () => {
        const params = buildQueryParameters();
        expect(params).toHaveProperty("limit");
        expect(params.limit).toBe(-1);
        expect(params).toHaveProperty("skip");
        expect(params.skip).toBe(0);
        expect(params).toHaveProperty("sort");
        expect(params.sort).toStrictEqual({});
        expect(params).toHaveProperty("filter");
        expect(params.filter).toStrictEqual({});
    });

    it("should build query params with input", () => {
        const params = buildQueryParameters({
            limit: 20,
            skip: 10,
            filter: JSON.stringify({name: "hello"}),
            sort: JSON.stringify({name: -1}),
        });
        expect(params.limit).toBe(20);
        expect(params.skip).toBe(10);
        expect(params.filter).toStrictEqual({name: "hello"});
        expect(params.sort).toStrictEqual({name: -1});
    });

    it("hands populate and populateLevel through under the names the resolvers read", () => {
        const params = buildQueryParameters({populate: ["bundle"], populateLevel: 2});
        expect(params).toMatchObject({populate: ["bundle"], populateLevel: 2});
        expect(params).not.toHaveProperty("populateByLevel");
    });

    it("keeps populateLevel 0 apart from an absent one", () => {
        expect(buildQueryParameters({populateLevel: 0})).toMatchObject({populateLevel: 0});
        expect(buildQueryParameters({}).populate).toBeUndefined();
        expect(buildQueryParameters({})).toMatchObject({populateLevel: undefined});
    });
});

describe("Test normalizePopulateLevel", () => {

    it("uses the fallback when no level is given", () => {
        expect(normalizePopulateLevel(undefined, 1)).toBe(1);
        expect(normalizePopulateLevel(undefined)).toBe(0);
    });

    it("keeps a whole non-negative level", () => {
        expect(normalizePopulateLevel(0, 1)).toBe(0);
        expect(normalizePopulateLevel(3, 1)).toBe(3);
    });

    it("rounds a fractional level down", () => {
        expect(normalizePopulateLevel(1.9, 0)).toBe(1);
    });

    it("treats a negative level as no population", () => {
        expect(normalizePopulateLevel(-2, 1)).toBe(0);
    });

    it("uses the fallback for a level that is not a finite number", () => {
        expect(normalizePopulateLevel(Number.NaN, 1)).toBe(1);
        expect(normalizePopulateLevel(Number.POSITIVE_INFINITY, 1)).toBe(1);
    });
});

describe("Test matchesFreeText", () => {
    const entity = { name: "customers", label: "Customers", description: "All our clients" };

    it("should match every item without q", () => {
        expect(matchesFreeText(entity)).toBe(true);
        expect(matchesFreeText(entity, "  ")).toBe(true);
    });

    it("should match name, label or description case-insensitive", () => {
        expect(matchesFreeText(entity, "customer")).toBe(true);
        expect(matchesFreeText(entity, "CLIENTS")).toBe(true);
        expect(matchesFreeText(entity, "invoice")).toBe(false);
    });

    it("should need every word of q", () => {
        expect(matchesFreeText(entity, "customer clients")).toBe(true);
        expect(matchesFreeText(entity, "customer invoice")).toBe(false);
    });

    it("should read getters of a class instance", () => {
        class Item { get label() { return "Orders"; } }
        expect(matchesFreeText(new Item(), "order")).toBe(true);
    });
});

describe("Test buildQueryParameters q", () => {
    it("should trim q and drop an empty one", () => {
        expect(buildQueryParameters({ q: " customer " }).q).toBe("customer");
        expect(buildQueryParameters({ q: "  " }).q).toBeUndefined();
    });
});
