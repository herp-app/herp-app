import { parse } from "herp-expressions";
import { counterBaseName, counterDrawsOf, indexFormatProblems, printedScopeValue, scopedCounterName } from "./counterScope.js";

/**
 * @file Tests of the scope of a counter (`{{index(name;length;scope:…)}}`): the name of a scoped
 * counter (`<name>:<value>…`), the draws a format needs once its scope values are known, the
 * value a scope takes from the format's own context expression, and the checks a format has to
 * pass in the configuration (no `:` in a counter name, a readable scope, one scope per counter,
 * no scope where it is not supported, only the allowed context keys).
 */

const VARIANT_FORMAT = "{{context(record:/product.productType.code;defaultValue:)}}{{context(record:/product.code;defaultValue:X)}}"
    + "{{index(productSku;4;scope:record:/product.productType.code,record:/product.code)}}";

describe("counter scope", () => {
    describe("names", () => {
        it("joins the base name and the scope values with a colon", () => {
            expect(scopedCounterName("productSku", ["10", "00"])).toBe("productSku:10:00");
            expect(scopedCounterName("productSku", ["", "9900"])).toBe("productSku::9900");
        });

        it("escapes a colon inside a value, so two scopes never meet in one name", () => {
            expect(scopedCounterName("n", ["a:b", "c"])).not.toBe(scopedCounterName("n", ["a", "b:c"]));
            expect(scopedCounterName("n", ["50%"])).toBe("n:50%25");
        });

        it("reads the base name of a scoped counter, and a plain name as it is", () => {
            expect(counterBaseName("productSku:10:00")).toBe("productSku");
            expect(counterBaseName("productSku")).toBe("productSku");
        });
    });

    describe("draws of a format", () => {
        const values: Record<string, unknown> = { "record:/product.productType.code": "10", "record:/product.code": "00" };
        const read = (contextKey: string, path: string): unknown => values[`${contextKey}:${path}`];

        it("draws a counter without scope under its name", () => {
            expect(counterDrawsOf(parse("A-{{index(orderNumber;5)}}"))).toEqual([{ key: "orderNumber", counterName: "orderNumber" }]);
        });

        it("draws a scoped counter under its draw key from the counter of its scope values", () => {
            expect(counterDrawsOf(parse(VARIANT_FORMAT), read)).toEqual([{
                key: "productSku;scope:record:/product.productType.code,record:/product.code",
                counterName: "productSku:10:00",
            }]);
        });

        it("draws one counter once, also when the format names it twice", () => {
            expect(counterDrawsOf(parse("{{index(a;3)}}-{{index(a;5)}}"))).toEqual([{ key: "a", counterName: "a" }]);
        });

        it("draws nothing when a scope value is missing", () => {
            expect(counterDrawsOf(parse("{{index(a;3;scope:record:/customer)}}"), () => undefined)).toBeUndefined();
            expect(counterDrawsOf(parse("{{index(a;3;scope:record:/customer)}}"), () => ({ _hid: "x" }))).toBeUndefined();
            expect(counterDrawsOf(parse("{{index(a;3;scope:record:/customer)}}"))).toBeUndefined();
        });

        it("takes a number as its text and keeps an empty text", () => {
            expect(counterDrawsOf(parse("{{index(a;3;scope:record:/n,record:/e)}}"), (_key, path) => (path === "/n" ? 12 : " "))?.[0]?.counterName)
                .toBe("a:12:");
        });
    });

    describe("the value of a scope path", () => {
        it("is what the format prints for that path, its defaultValue included", () => {
            const value = printedScopeValue(parse(VARIANT_FORMAT), (_key, path) => (path === "/product.code" ? "9900" : undefined));

            expect(value("record", "/product.productType.code")).toBe("");
            expect(value("record", "/product.code")).toBe("9900");
        });

        it("is the value itself for a path the format does not print", () => {
            const value = printedScopeValue(parse("{{index(a;3;scope:record:/customer)}}"), () => "C-1");

            expect(value("record", "/customer")).toBe("C-1");
        });

        it("is missing when the printed expression fails with its error fallback", () => {
            const value = printedScopeValue(parse("{{context(record:/code;error:No code)}}{{index(a;3;scope:record:/code)}}"), () => undefined);

            expect(value("record", "/code")).toBeUndefined();
        });
    });

    describe("checks of a format", () => {
        const serial = { contextKeys: ["record"] };

        it("passes a format without scope and the his variant format", () => {
            expect(indexFormatProblems("A-{{index(orderNumber;5)}}{{date(YY)}}", serial)).toEqual([]);
            expect(indexFormatProblems(VARIANT_FORMAT, serial)).toEqual([]);
        });

        it("refuses a colon in a counter name", () => {
            expect(indexFormatProblems("{{index(product:Sku;4)}}", serial)).toEqual([expect.stringContaining('"product:Sku"')]);
        });

        it("refuses a third parameter that is no readable scope", () => {
            expect(indexFormatProblems("{{index(a;4;record:/x)}}", serial)).toEqual([expect.stringContaining("scope")]);
            expect(indexFormatProblems("{{index(a;4;scope:record)}}", serial)).toEqual([expect.stringContaining("scope")]);
        });

        it("refuses the same counter with two different scopes in one format", () => {
            expect(indexFormatProblems("{{index(a;3)}}-{{index(a;3;scope:record:/x)}}", serial)).toEqual([expect.stringContaining('"a"')]);
            expect(indexFormatProblems("{{index(a;3;scope:record:/x)}}-{{index(a;3;scope:record:/y)}}", serial)).toHaveLength(1);
            expect(indexFormatProblems("{{index(a;3;scope:record:/x)}}-{{index(a;5;scope:record:/x)}}", serial)).toEqual([]);
        });

        it("refuses a scope where none is supported", () => {
            expect(indexFormatProblems("{{index(weight;1;scope:record:/x)}}", "refuse")).toEqual([expect.stringContaining("scope")]);
            expect(indexFormatProblems("{{index(weight)}}", "refuse")).toEqual([]);
        });

        it("refuses a scope that reads another context than the allowed ones", () => {
            expect(indexFormatProblems("{{index(a;3;scope:formValues:/x)}}", serial)).toEqual([expect.stringContaining("formValues:/x")]);
            expect(indexFormatProblems("{{index(a;3;scope:formValues:/x)}}", "any")).toEqual([]);
        });
    });
});
