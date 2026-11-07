import { buildQueryParameters, matchesFreeText } from "./QueryUtils.js";

/**
 * @file Tests the list query helpers: parsing of the list parameters and the
 * free-text match of in-memory config lists.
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
