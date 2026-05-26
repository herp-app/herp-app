import { buildQueryParameters } from "./QueryUtils.js";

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